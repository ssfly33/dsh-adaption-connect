/**
 * dsh-adaption-pool — proxy pool half.
 *
 * A subscription is fetched as sing-box JSON (User-Agent: sing-box <version>), cleaned down to
 * its node outbounds, and run by a local sing-box process: one `mixed` inbound per enabled node
 * on 127.0.0.1 plus one route rule per inbound. The plugin's own HTTP relay in front of it maps
 * an Adaption account to its assigned node's inbound, so each API key leaves through one node.
 *
 * Everything in here is plain Node (no third-party packages) and the pure helpers
 * (parseSingBoxSubscription, buildSingBoxConfig, displayOrder, computeAssignments) are exported
 * for tests.
 */
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { chmod, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { dirname, join } from 'node:path'
import tls from 'node:tls'
import { gunzipSync, inflateRawSync } from 'node:zlib'

export const CORE_VERSION = '1.14.13'
export const UPSTREAM_HOST = 'api.prod.adaptionlabs.ai'
const UPSTREAM_PATH = '/api/v1/models?type=hosted'
const GROUP_OUTBOUND_TYPES = new Set(['direct', 'block', 'dns', 'selector', 'urltest'])
const TEST_CONCURRENCY = 8
const TEST_TIMEOUT_MS = 8000
const PRECHECK_TIMEOUT_MS = 6000
// Download mirrors for the pinned sing-box release. '' = official GitHub. Before downloading,
// every mirror is probed in parallel with a small ranged GET; the fastest reachable one is used
// first and dead ones are skipped automatically.
const CORE_MIRRORS = ['', 'https://gh-proxy.com', 'https://ghproxy.net', 'https://ghfast.top', 'https://gh.llkk.cc']
const MIRROR_PROBE_BYTES = 65536
const MIRROR_PROBE_TIMEOUT_MS = 6000
// A TLS client talking to a plaintext server fails with one of these messages. OpenSSL / Go use
// "wrong version number", BoringSSL (Electron's Node) reports "WRONG_VERSION_NUMBER".
const PLAINTEXT_TLS_ERROR = /wrong[ _]version[ _]number|not look like a TLS handshake|packet[ _]length[ _]too[ _]long|http[ _]request|record layer/i

/** Pinned sing-box release assets and their SHA256 (from the GitHub release). */
export const CORE_ASSETS = {
  'win32-x64': { file: `sing-box-${CORE_VERSION}-windows-amd64.zip`, sha256: '1f26cda2c91e9b295ca9d19d593bfa31cc42265638c36df7c0d24400d22eab11' },
  'win32-arm64': { file: `sing-box-${CORE_VERSION}-windows-arm64.zip`, sha256: 'a83afb55339de1724f2cdffc0a146a68bc74f458bf1bbbf7aded649acadea909' },
  'linux-x64': { file: `sing-box-${CORE_VERSION}-linux-amd64.tar.gz`, sha256: '330664c1c5e10594ca2800a92365459afff3edaf1fae23d8231704f9c136bdb6' },
  'linux-arm64': { file: `sing-box-${CORE_VERSION}-linux-arm64.tar.gz`, sha256: '7575d2f2cbf7b94a69d3d2d14e7c999eb1f26ead5b8fed0679e3170a0fe70b6b' },
  'darwin-x64': { file: `sing-box-${CORE_VERSION}-darwin-amd64.tar.gz`, sha256: '602f597092772871f6d86b7ab8ee182addc978467ab2373cfc779f6526acfd46' },
  'darwin-arm64': { file: `sing-box-${CORE_VERSION}-darwin-arm64.tar.gz`, sha256: '78918bc5ca590f6a49b0b225aea9c29d11d2239e547549fff0aa4b2d266ef50c' },
}

/* ------------------------------------------------------------------ pure helpers */

/**
 * Keep only node outbounds of a sing-box subscription, in subscription order. Groups, rules,
 * DNS and inbounds from the subscription are dropped. Node tags become internal ids (n0, n1…)
 * so a node can be renamed or reordered by the provider without breaking assignments.
 */
export function parseSingBoxSubscription(json) {
  const outbounds = Array.isArray(json?.outbounds) ? json.outbounds : null
  if (!outbounds) throw new Error('订阅不是 sing-box 格式（缺少 outbounds）')
  const nodes = []
  for (const o of outbounds) {
    if (!o || typeof o !== 'object') continue
    const type = typeof o.type === 'string' ? o.type : ''
    if (type === '' || GROUP_OUTBOUND_TYPES.has(type)) continue
    if (typeof o.tag !== 'string' || o.tag === '') continue
    const id = `n${nodes.length}`
    const config = { ...o, tag: id }
    delete config.detour
    delete config['dialer-proxy']
    nodes.push({ id, name: o.tag, type, config })
  }
  if (nodes.length === 0) throw new Error('订阅里没有可用的节点')
  return nodes
}

/** One TLS ClientHello against host:port; resolves 'ok' or the error message. */
function probeTls(host, port, servername, timeoutMs) {
  return new Promise((resolve) => {
    let done = false
    const socket = tls.connect({ host, port, servername: servername || host, rejectUnauthorized: false, timeout: timeoutMs }, () => {
      if (done) return
      done = true
      try { socket.destroy() } catch { /* ignore */ }
      resolve('ok')
    })
    const finish = (value) => {
      if (done) return
      done = true
      try { socket.destroy() } catch { /* ignore */ }
      resolve(value)
    }
    socket.on('error', (error) => finish(String(error?.message ?? error)))
    socket.on('timeout', () => finish('timeout'))
    socket.on('close', () => finish('closed'))
  })
}

/**
 * Some subscriptions mark vmess nodes as tls.enabled while the server only speaks plaintext ws.
 * Probe such nodes; when the server clearly answers in plaintext (not a TLS record), drop the
 * TLS flag so the node can be used. Anything ambiguous (timeout, network error, successful
 * handshake) leaves the node untouched.
 */
export async function repairPlaintextTls(nodes, options = {}) {
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 3500
  const concurrency = Number(options.concurrency) > 0 ? Number(options.concurrency) : 8
  const candidates = (Array.isArray(nodes) ? nodes : []).filter((n) => n && n.type === 'vmess' && n.config && n.config.tls && n.config.tls.enabled === true
    && typeof n.config.server === 'string' && n.config.server !== '' && Number(n.config.server_port) > 0)
  const fixed = []
  let sampleError = ''
  let cursor = 0
  const worker = async () => {
    while (cursor < candidates.length) {
      const node = candidates[cursor++]
      const result = await probeTls(node.config.server, Number(node.config.server_port), node.config.tls.server_name || node.config.server, timeoutMs)
      if (result !== 'ok' && sampleError === '') sampleError = result.slice(0, 160)
      if (result !== 'ok' && PLAINTEXT_TLS_ERROR.test(result)) {
        node.config = { ...node.config, tls: { ...node.config.tls, enabled: false } }
        fixed.push(node.name || node.id)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, candidates.length)) }, worker))
  return { checked: candidates.length, repaired: fixed.length, fixed, sampleError }
}

/** One mixed inbound on 127.0.0.1 per node, routed to that node's outbound. */
export function buildSingBoxConfig(nodes, ports) {
  const inbounds = []
  const rules = []
  const outbounds = nodes.map((node, index) => {
    const inbound = `in-${node.id}`
    inbounds.push({ type: 'mixed', tag: inbound, listen: '127.0.0.1', listen_port: ports[index] })
    rules.push({ inbound: [inbound], action: 'route', outbound: node.id })
    return { ...node.config, tag: node.id }
  })
  outbounds.push({ type: 'direct', tag: 'direct' })
  return {
    log: { level: 'warn', timestamp: true },
    dns: { servers: [{ type: 'local', tag: 'local' }] },
    inbounds,
    outbounds,
    route: { rules, final: 'direct', default_domain_resolver: 'local' },
  }
}

/** Display order: enabled + usable nodes first (subscription order), then disabled/invalid ones. */
export function displayOrder(nodes) {
  const good = []
  const rest = []
  for (const node of nodes) {
    if (node.enabled === true && node.ok === true) good.push(node)
    else rest.push(node)
  }
  return [...good, ...rest]
}

/**
 * Stable identity of a node across subscription refreshes: name + type + connection fields,
 * excluding the positional tag (n0, n1…) and grouping hops. The same node keeps one fingerprint
 * no matter where it appears in the subscription, so deletion and state merge are name-position
 * independent.
 */
export function nodeFingerprint(node) {
  const config = node?.config && typeof node.config === 'object' ? node.config : {}
  const { tag, detour, 'dialer-proxy': dialerProxy, ...rest } = config
  return createHash('sha1').update(JSON.stringify([node?.name ?? '', node?.type ?? '', rest])).digest('hex')
}

/**
 * Merge a freshly parsed subscription into the stored node list.
 * - Nodes are matched by fingerprint, so renamed or re-ordered nodes keep their state.
 * - Duplicate fingerprints inside one subscription are skipped (first occurrence wins).
 * - Fingerprints listed in `deletedFps` are dropped (persistent deletion across refreshes).
 * - Fingerprints in `resetFps` (TLS-repaired nodes) get their ok/latency cleared for a re-test.
 * Returns { nodes, idMap } where idMap maps changed old node ids to their new ids.
 */
export function mergeSubscriptionNodes(oldNodes, parsed, deletedFps, resetFps) {
  const deleted = new Set(Array.isArray(deletedFps) ? deletedFps : [])
  const reset = resetFps instanceof Set ? resetFps : null
  const oldByFp = new Map((Array.isArray(oldNodes) ? oldNodes : []).map((n) => [n.fingerprint || nodeFingerprint(n), n]))
  const seen = new Set()
  const nodes = []
  const idMap = {}
  for (const fresh of Array.isArray(parsed) ? parsed : []) {
    const fp = nodeFingerprint(fresh)
    if (deleted.has(fp) || seen.has(fp)) continue
    seen.add(fp)
    const old = oldByFp.get(fp)
    const node = {
      id: fresh.id,
      name: fresh.name,
      type: fresh.type,
      config: fresh.config,
      fingerprint: fp,
      enabled: old ? old.enabled === true : false,
      ok: old && !(reset && reset.has(fp)) ? old.ok : null,
      latencyMs: old && !(reset && reset.has(fp)) ? old.latencyMs : null,
      checkedAt: old ? old.checkedAt || 0 : 0,
      fails: old ? Number(old.fails) || 0 : 0,
      autoDisabled: old ? old.autoDisabled === true : false,
    }
    if (old && old.id !== fresh.id) idMap[old.id] = fresh.id
    nodes.push(node)
  }
  return { nodes, idMap }
}

/**
 * Apply one probe result to a node. Two consecutive failures auto-disable an enabled node
 * (marks autoDisabled and turns it off); a success clears the failure counter. Returns true
 * when this call auto-disabled the node.
 */
export function applyTestResult(node, ok, latencyMs, now = Date.now()) {
  node.ok = ok === true
  node.latencyMs = node.ok ? (typeof latencyMs === 'number' ? latencyMs : null) : null
  node.checkedAt = now
  if (node.ok) {
    node.fails = 0
    return false
  }
  node.fails = (Number(node.fails) || 0) + 1
  if (node.fails >= 2 && node.enabled === true && node.autoDisabled !== true) {
    node.enabled = false
    node.autoDisabled = true
    return true
  }
  return false
}

/**
 * Bind active accounts to usable nodes. Sticky: an account keeps its previous node while that
 * node is still usable; free nodes go to the fastest (latency, then subscription order) account
 * without one. A surplus of usable nodes changes nothing. Returns the alert when usable nodes
 * are fewer than active accounts.
 */
export function computeAssignments(accounts, nodes, previous = {}) {
  const active = accounts.filter((a) => a && a.enabled && typeof a.apiKey === 'string' && a.apiKey !== '')
  const usable = nodes.filter((n) => n && n.enabled === true && n.ok === true)
  const usableIds = new Set(usable.map((n) => n.id))
  const order = new Map(nodes.map((n, i) => [n.id, i]))
  const assigned = new Map()
  const used = new Set()
  for (const a of active) {
    const prev = previous && previous[a.id]
    if (prev && usableIds.has(prev) && !used.has(prev)) {
      assigned.set(a.id, prev)
      used.add(prev)
    }
  }
  const free = usable
    .filter((n) => !used.has(n.id))
    .sort((x, y) => (x.latencyMs ?? Infinity) - (y.latencyMs ?? Infinity) || (order.get(x.id) ?? 0) - (order.get(y.id) ?? 0))
  for (const a of active) {
    if (assigned.has(a.id)) continue
    const node = free.shift()
    if (node) {
      assigned.set(a.id, node.id)
      used.add(node.id)
    }
  }
  const direct = active.filter((a) => !assigned.has(a.id)).map((a) => a.id)
  const alert = usable.length < active.length
    ? { activeApis: active.length, usableNodes: usable.length, missing: active.length - usable.length, at: Date.now() }
    : null
  return { assignments: Object.fromEntries(assigned), direct, alert }
}

/** Free local TCP ports on 127.0.0.1. */
export async function allocatePorts(count) {
  const servers = []
  const ports = []
  try {
    for (let i = 0; i < count; i++) {
      const server = net.createServer()
      await new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, '127.0.0.1', resolve)
      })
      ports.push(server.address().port)
      servers.push(server)
    }
  } finally {
    await Promise.all(servers.map((s) => new Promise((resolve) => s.close(resolve))))
  }
  return ports
}

/* ------------------------------------------------------------------ archives */

/** First entry whose name matches `nameRe` (a file) from a zip buffer. */
export function extractFromZip(buf, nameRe) {
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) return null
  const count = buf.readUInt16LE(eocd + 10)
  let offset = buf.readUInt32LE(eocd + 16)
  for (let n = 0; n < count; n++) {
    if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== 0x02014b50) break
    const method = buf.readUInt16LE(offset + 10)
    const compSize = buf.readUInt32LE(offset + 20)
    const nameLen = buf.readUInt16LE(offset + 28)
    const extraLen = buf.readUInt16LE(offset + 30)
    const commentLen = buf.readUInt16LE(offset + 32)
    const localOffset = buf.readUInt32LE(offset + 42)
    const name = buf.subarray(offset + 46, offset + 46 + nameLen).toString('utf8')
    offset += 46 + nameLen + extraLen + commentLen
    if (name.endsWith('/') || !nameRe.test(name)) continue
    const lnameLen = buf.readUInt16LE(localOffset + 26)
    const lextraLen = buf.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + lnameLen + lextraLen
    const data = buf.subarray(dataStart, dataStart + compSize)
    return method === 0 ? data : inflateRawSync(data)
  }
  return null
}

/** First entry whose name matches `nameRe` (a file) from a .tar.gz buffer. */
export function extractFromTarGz(buf, nameRe) {
  const tar = gunzipSync(buf)
  let offset = 0
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every((b) => b === 0)) break
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '')
    const size = parseInt(header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim(), 8) || 0
    const type = header[156]
    offset += 512
    if ((type === 0 || type === 48) && nameRe.test(name)) return tar.subarray(offset, offset + size)
    offset += Math.ceil(size / 512) * 512
  }
  return null
}

/* ------------------------------------------------------------------ core process */

function runProcess(bin, args, timeoutMs) {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let done = false
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    const timer = setTimeout(() => { try { child.kill() } catch { /* gone */ } }, timeoutMs)
    child.stdout.on('data', (d) => { stdout += d })
    child.stderr.on('data', (d) => { stderr += d })
    child.on('error', (error) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve({ code: -1, stdout, stderr: String(error?.message ?? error) })
    })
    child.on('close', (code) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve({ code, stdout, stderr })
    })
  })
}

function tcpProbe(port, timeoutMs = 500) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port })
    const timer = setTimeout(() => { socket.destroy(); reject(new Error('timeout')) }, timeoutMs)
    socket.once('connect', () => { clearTimeout(timer); socket.destroy(); resolve() })
    socket.once('error', (error) => { clearTimeout(timer); reject(error) })
  })
}

/** Downloads, verifies and runs the pinned sing-box binary. */
export class CoreManager {
  constructor(options) {
    this.dir = options.dir
    this.getConfig = options.getConfig
    this.logger = options.logger
    this.status = 'stopped'
    this.lastError = ''
    this.lastMirror = ''
    this.version = CORE_VERSION
    this.child = null
    this.logStream = null
  }

  warn(message) {
    try { this.logger?.warn?.(message) } catch { /* logging must never break requests */ }
  }

  binaryPath() {
    const custom = String(this.getConfig?.()?.proxyCorePath ?? '').trim()
    if (custom) return custom
    return join(this.dir, 'bin', process.platform === 'win32' ? 'sing-box.exe' : 'sing-box')
  }

  async installed() {
    try { return (await stat(this.binaryPath())).isFile() } catch { return false }
  }

  async ensureInstalled(onProgress) {
    if (await this.installed()) return this.binaryPath()
    const key = `${process.platform}-${process.arch}`
    const asset = CORE_ASSETS[key]
    if (!asset) throw new Error(`没有适用于 ${key} 的 sing-box 二进制`)
    const mirrors = await this.rankMirrors(asset.file, onProgress)
    const target = `https://github.com/SagerNet/sing-box/releases/download/v${CORE_VERSION}/${asset.file}`
    let lastError = null
    for (const mirror of mirrors) {
      const host = mirror === '' ? 'github.com' : new URL(mirror).host
      try {
        onProgress?.(mirror === '' ? `从 GitHub（直连）下载 sing-box ${CORE_VERSION}…` : `从镜像 ${host} 下载 sing-box ${CORE_VERSION}…`)
        const response = await fetch(mirror === '' ? target : `${mirror}/${target}`, {
          headers: { 'User-Agent': `dsh-adaption-pool/${CORE_VERSION}` },
          redirect: 'follow',
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const buf = Buffer.from(await response.arrayBuffer())
        const digest = createHash('sha256').update(buf).digest('hex')
        if (digest !== asset.sha256) throw new Error('SHA256 校验不匹配')
        onProgress?.('解压 sing-box…')
        const binary = asset.file.endsWith('.zip')
          ? extractFromZip(buf, /(^|\/)sing-box(\.exe)?$/)
          : extractFromTarGz(buf, /(^|\/)sing-box$/)
        if (!binary || binary.length === 0) throw new Error('sing-box 压缩包中没有找到可执行文件')
        const path = this.binaryPath()
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, binary, { mode: 0o755 })
        if (process.platform !== 'win32') { try { await chmod(path, 0o755) } catch { /* best effort */ } }
        this.lastMirror = host
        return path
      } catch (error) {
        lastError = error
        this.warn(`dsh-adaption-pool: download via ${host} failed: ${error?.message ?? error}`)
      }
    }
    throw new Error(`下载 sing-box 失败：所有下载源（GitHub 与镜像）均不可用（最后错误：${String(lastError?.message ?? lastError).slice(0, 200)}）。可在代理设置中手动填写 sing-box 程序路径`)
  }

  /**
   * Probe every mirror with a small ranged GET in parallel and return the reachable ones
   * ordered fast → slow ('' = official GitHub first-class entry).
   */
  async rankMirrors(assetFile, onProgress) {
    const target = `https://github.com/SagerNet/sing-box/releases/download/v${CORE_VERSION}/${assetFile}`
    onProgress?.(`正在测速 ${CORE_MIRRORS.length} 个下载源…`)
    const probed = await Promise.all(CORE_MIRRORS.map(async (mirror) => {
      const started = Date.now()
      try {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), MIRROR_PROBE_TIMEOUT_MS)
        const response = await fetch(mirror === '' ? target : `${mirror}/${target}`, {
          headers: { 'User-Agent': `dsh-adaption-pool/${CORE_VERSION}`, Range: `bytes=0-${MIRROR_PROBE_BYTES - 1}` },
          redirect: 'follow',
          signal: controller.signal,
        })
        if (!response.ok && response.status !== 206) throw new Error(`HTTP ${response.status}`)
        await response.arrayBuffer()
        clearTimeout(timer)
        return { mirror, ms: Date.now() - started }
      } catch {
        return null
      }
    }))
    const ok = probed.filter(Boolean).sort((a, b) => a.ms - b.ms).map((r) => r.mirror)
    if (ok.length === 0) {
      throw new Error('所有下载源（GitHub 与镜像）均无法访问，请检查网络，或在代理设置中手动填写 sing-box 程序路径')
    }
    const best = ok[0] === '' ? 'github.com' : new URL(ok[0]).host
    onProgress?.(`测速完成：${ok.length} 个下载源可用，优先使用 ${best}`)
    return ok
  }

  async check(configPath) {
    const bin = await this.ensureInstalled()
    const result = await runProcess(bin, ['check', '-c', configPath], 20000)
    if (result.code !== 0) throw new Error(`sing-box 配置校验失败：${(result.stderr || result.stdout || '').trim().slice(-300)}`)
  }

  /** Start an extra sing-box process for out-of-band testing, independent of the main core. */
  async startTemporary(configPath, readyPort) {
    const bin = await this.ensureInstalled()
    const child = spawn(bin, ['run', '-c', configPath], { cwd: dirname(configPath), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    child.on('error', () => { /* exit handling below covers failures */ })
    let stderrTail = ''
    child.stderr?.on('data', (chunk) => { stderrTail = (stderrTail + chunk.toString()).slice(-2000) })
    const deadline = Date.now() + 8000
    for (;;) {
      try { await tcpProbe(readyPort); break } catch { /* not yet */ }
      if (Date.now() > deadline) {
        try { child.kill() } catch { /* gone */ }
        throw new Error(`临时检测内核启动超时${stderrTail.trim() ? `：${stderrTail.trim().slice(-200)}` : ''}`)
      }
      await new Promise((resolve) => setTimeout(resolve, 120))
    }
    return child
  }

  async stopTemporary(child) {
    if (!child) return
    try { child.kill() } catch { /* gone */ }
    await new Promise((resolve) => {
      const timer = setTimeout(() => { try { child.kill('SIGKILL') } catch { /* gone */ } resolve() }, 1500)
      child.once('exit', () => { clearTimeout(timer); resolve() })
    })
  }

  async start(configPath, readyPort) {
    if (this.child) await this.stop()
    const bin = await this.ensureInstalled()
    this.status = 'starting'
    this.lastError = ''
    const logDir = join(this.dir, 'sing-box')
    await mkdir(logDir, { recursive: true })
    const logStream = createWriteStream(join(logDir, 'sing-box.log'), { flags: 'a', mode: 0o600 })
    this.logStream = logStream
    const child = spawn(bin, ['run', '-c', configPath], { cwd: dirname(configPath), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    this.child = child
    let stderrTail = ''
    child.stdout.on('data', (chunk) => logStream.write(chunk))
    child.stderr.on('data', (chunk) => {
      stderrTail = (stderrTail + chunk.toString()).slice(-2000)
      logStream.write(chunk)
    })
    child.once('exit', (code, signal) => {
      if (this.child !== child) return
      this.child = null
      try { logStream.end() } catch { /* closed */ }
      this.logStream = null
      if (this.status === 'running' || this.status === 'starting') {
        this.status = 'error'
        const tail = stderrTail.trim().slice(-300)
        this.lastError = `sing-box 已退出（${code ?? signal}）${tail ? `：${tail}` : ''}`
      }
    })
    const deadline = Date.now() + 8000
    for (;;) {
      if (this.child !== child) throw new Error(this.lastError || 'sing-box 启动失败')
      try { await tcpProbe(readyPort); break } catch { /* not yet */ }
      if (Date.now() > deadline) {
        try { child.kill() } catch { /* gone */ }
        this.status = 'error'
        this.lastError = 'sing-box 启动超时'
        throw new Error(this.lastError)
      }
      await new Promise((resolve) => setTimeout(resolve, 120))
    }
    this.status = 'running'
    this.lastError = ''
  }

  async stop() {
    const child = this.child
    this.child = null
    if (!child) {
      if (this.status !== 'not_installed') this.status = 'stopped'
      return
    }
    this.status = 'stopped'
    try { child.kill() } catch { /* gone */ }
    await new Promise((resolve) => {
      const timer = setTimeout(() => { try { child.kill('SIGKILL') } catch { /* gone */ } resolve() }, 1500)
      child.once('exit', () => { clearTimeout(timer); resolve() })
    })
  }
}

/* ------------------------------------------------------------------ tunnel & relay */

export function openTunnel(proxyPort, host, port, timeoutMs, options = {}) {
  return new Promise((resolve, reject) => {
    let settled = false
    const done = (error, socket) => {
      if (settled) { try { socket?.destroy() } catch { /* ignore */ } return }
      settled = true
      clearTimeout(timer)
      if (error) reject(error)
      else resolve(socket)
    }
    const request = http.request({
      host: '127.0.0.1',
      port: proxyPort,
      method: 'CONNECT',
      path: `${host}:${port}`,
      headers: { Host: `${host}:${port}` },
      agent: false,
    })
    const timer = setTimeout(() => { try { request.destroy() } catch { /* ignore */ } done(new Error('代理连接超时')) }, timeoutMs)
    request.once('connect', (response, socket, head) => {
      if (response.statusCode !== 200) {
        socket.destroy()
        done(new Error(`代理 CONNECT 失败：HTTP ${response.statusCode}`))
        return
      }
      if (head && head.length) socket.unshift(head)
      if (options.tls === false) {
        done(null, socket)
        return
      }
      const secure = tls.connect({ socket, servername: options.servername ?? host, ...(options.rejectUnauthorized === false ? { rejectUnauthorized: false } : {}) })
      secure.once('secureConnect', () => done(null, secure))
      secure.once('error', (error) => done(error))
    })
    request.once('error', (error) => done(error))
    request.end()
  })
}

function upstreamHeaders(incoming, host) {
  const out = {}
  for (const [key, value] of Object.entries(incoming || {})) {
    if (value === undefined) continue
    const lower = key.toLowerCase()
    if (lower === 'host' || lower === 'connection' || lower === 'proxy-connection' || lower === 'keep-alive') continue
    out[key] = value
  }
  out.Host = host
  out.Connection = 'close'
  return out
}

/** Probe one node: CONNECT through its inbound and fetch the models endpoint; any HTTP status is usable. */
export function testThroughProxy(proxyPort, timeoutMs = TEST_TIMEOUT_MS, upstream = { host: UPSTREAM_HOST, port: 443, tls: true }) {
  return new Promise((resolve, reject) => {
    let done = false
    let socket
    const finish = (error) => {
      if (done) return
      done = true
      clearTimeout(timer)
      try { socket?.destroy() } catch { /* ignore */ }
      if (error) reject(error)
      else resolve(true)
    }
    const timer = setTimeout(() => finish(new Error('节点检测超时')), timeoutMs)
    openTunnel(proxyPort, upstream.host, upstream.port, timeoutMs, { tls: upstream.tls !== false }).then((secure) => {
      socket = secure
      if (done) { secure.destroy(); return }
      const request = http.request({
        createConnection: () => secure,
        method: 'GET',
        path: UPSTREAM_PATH,
        headers: { Host: upstream.host, Connection: 'close', Accept: 'application/json' },
      })
      request.once('response', (response) => {
        response.resume()
        response.once('end', () => finish())
        response.once('error', (error) => finish(error))
      })
      request.once('error', (error) => finish(error))
      request.end()
    }).catch((error) => finish(error))
  })
}

/** Forward an incoming relay request to Adaption, through `proxyPort` when given. */
export function forwardRequest(req, res, proxyPort, path, upstream = { host: UPSTREAM_HOST, port: 443, tls: true }) {
  let socket
  const start = async () => {
    if (proxyPort) socket = await openTunnel(proxyPort, upstream.host, upstream.port, 15000, { tls: upstream.tls !== false })
    const headers = upstreamHeaders(req.headers, upstream.host)
    const upstreamReq = socket
      ? http.request({ createConnection: () => socket, method: req.method, path, headers })
      : upstream.tls === false
        ? http.request({ host: upstream.host, port: upstream.port, method: req.method, path, headers })
        : https.request({ host: upstream.host, port: upstream.port, method: req.method, path, headers })
    upstreamReq.once('response', (upstreamRes) => {
      if (res.destroyed) { upstreamRes.destroy(); return }
      res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers)
      upstreamRes.pipe(res)
      upstreamRes.once('error', () => res.destroy())
    })
    upstreamReq.once('error', (error) => {
      if (!res.headersSent) {
        const body = JSON.stringify({ error: { message: `Adaption 上游请求失败：${error?.message ?? error}` } })
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) })
        res.end(body)
      } else {
        res.destroy()
      }
    })
    res.once('close', () => { if (!res.writableFinished) upstreamReq.destroy() })
    req.once('error', () => upstreamReq.destroy())
    req.pipe(upstreamReq)
  }
  start().catch((error) => {
    try { socket?.destroy() } catch { /* ignore */ }
    if (!res.headersSent) {
      const body = JSON.stringify({ error: { message: `代理节点不可用：${error?.message ?? error}` } })
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) })
      res.end(body)
    } else {
      res.destroy()
    }
  })
}

/* ------------------------------------------------------------------ proxy pool */

export class ProxyPool {
  constructor(options) {
    this.dir = options.dir
    this.file = join(this.dir, 'proxy.json')
    this.getConfig = options.getConfig
    this.getAccounts = options.getAccounts
    this.logger = options.logger
    this.core = new CoreManager({ dir: this.dir, getConfig: this.getConfig, logger: this.logger })
    this.state = { nodes: [], fetchedAt: 0, fetchError: '', assignments: {}, alert: null, checkedAt: 0, tlsRepaired: 0, tlsRepairNote: '', deleted: [], nodeNotice: null }
    this.ports = new Map()
    this.relayPort = 0
    this.relayToken = randomBytes(16).toString('hex')
    this.relayServer = null
    this.timer = null
    this.testing = { running: false, done: 0, total: 0 }
    this.installing = { running: false, message: '' }
    this.disposed = false
    this.saveChain = Promise.resolve()
    this.opChain = Promise.resolve()
  }

  cfg() {
    return this.getConfig?.() ?? {}
  }

  get enabled() {
    return this.cfg().proxyEnabled === true
  }

  warn(message) {
    try { this.logger?.warn?.(message) } catch { /* logging must never break requests */ }
  }

  /* ---------------------------------------------------------- persistence */

  persist() {
    const snapshot = JSON.stringify({
      nodes: this.state.nodes,
      fetchedAt: this.state.fetchedAt,
      fetchError: this.state.fetchError,
      assignments: this.state.assignments,
      alert: this.state.alert,
      checkedAt: this.state.checkedAt,
      tlsRepaired: this.state.tlsRepaired,
      tlsRepairNote: this.state.tlsRepairNote,
      deleted: this.state.deleted,
      nodeNotice: this.state.nodeNotice,
    }, null, 2)
    this.saveChain = this.saveChain.then(async () => {
      await mkdir(dirname(this.file), { recursive: true })
      const tmp = `${this.file}.${randomBytes(6).toString('hex')}.tmp`
      await writeFile(tmp, snapshot, { encoding: 'utf8', mode: 0o600 })
      await rename(tmp, this.file)
      try { await chmod(this.file, 0o600) } catch { /* best effort */ }
    }).catch((error) => this.warn(`dsh-adaption-pool: failed to save proxy state: ${error?.message ?? error}`))
    return this.saveChain
  }

  async load() {
    try {
      const raw = JSON.parse(await readFile(this.file, 'utf8'))
      if (raw && Array.isArray(raw.nodes)) {
        this.state.nodes = raw.nodes
          .filter((n) => n && typeof n.id === 'string' && n.config && typeof n.config === 'object')
          .map((n) => ({
            id: n.id,
            name: String(n.name ?? n.id),
            type: String(n.type ?? ''),
            config: n.config,
            fingerprint: typeof n.fingerprint === 'string' && n.fingerprint !== '' ? n.fingerprint : nodeFingerprint(n),
            enabled: n.enabled === true,
            ok: typeof n.ok === 'boolean' ? n.ok : null,
            latencyMs: typeof n.latencyMs === 'number' ? n.latencyMs : null,
            checkedAt: Number(n.checkedAt) || 0,
            fails: Number(n.fails) || 0,
            autoDisabled: n.autoDisabled === true,
          }))
        this.state.fetchedAt = Number(raw.fetchedAt) || 0
        this.state.fetchError = typeof raw.fetchError === 'string' ? raw.fetchError : ''
        this.state.assignments = raw.assignments && typeof raw.assignments === 'object' ? raw.assignments : {}
        this.state.checkedAt = Number(raw.checkedAt) || 0
        this.state.tlsRepaired = Number(raw.tlsRepaired) || 0
        this.state.tlsRepairNote = typeof raw.tlsRepairNote === 'string' ? raw.tlsRepairNote : ''
        this.state.deleted = Array.isArray(raw.deleted)
          ? raw.deleted
            .filter((d) => d && typeof d.fp === 'string' && d.fp !== '' && d.config && typeof d.config === 'object')
            .slice(0, 500)
            .map((d) => ({ fp: d.fp, name: String(d.name ?? ''), type: String(d.type ?? ''), config: d.config, deletedAt: Number(d.deletedAt) || 0 }))
          : []
        this.state.nodeNotice = raw.nodeNotice && typeof raw.nodeNotice === 'object' && typeof raw.nodeNotice.message === 'string' ? raw.nodeNotice : null
      }
    } catch { /* first run */ }
    this.recompute()
  }

  /* ---------------------------------------------------------- assignment */

  recompute() {
    const accounts = (this.getAccounts?.() ?? []).map((a) => ({ id: a.id, enabled: a.enabled, apiKey: a.apiKey }))
    const nodes = this.state.nodes.map((n) => ({ id: n.id, enabled: n.enabled, ok: n.ok, latencyMs: n.latencyMs }))
    const result = computeAssignments(accounts, nodes, this.state.assignments || {})
    this.state.assignments = result.assignments
    this.state.alert = this.enabled ? result.alert : null
    return result
  }

  /** Called when accounts change (add/remove/enable). */
  accountsChanged() {
    this.recompute()
    this.persist().catch(() => {})
  }

  /* ---------------------------------------------------------- relay */

  async ensureRelay() {
    if (this.relayServer) return
    const server = http.createServer((req, res) => {
      try { this.handleRelay(req, res) } catch { try { res.destroy() } catch { /* ignore */ } }
    })
    server.on('clientError', (_error, socket) => { try { socket.destroy() } catch { /* ignore */ } })
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    this.relayPort = server.address().port
    this.relayServer = server
  }

  handleRelay(req, res) {
    const url = new URL(req.url, 'http://127.0.0.1')
    const match = url.pathname.match(/^\/p\/([a-f0-9]+)\/([^/]+)(\/.*)$/)
    if (!match || match[1] !== this.relayToken) {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end('{"error":{"message":"not found"}}')
      return
    }
    const accountId = decodeURIComponent(match[2])
    const rest = match[3]
    const path = `/api${rest}${url.search || ''}`
    const nodeId = this.state.assignments[accountId]
    const port = nodeId ? this.ports.get(nodeId) : undefined
    forwardRequest(req, res, port, path)
  }

  relayBaseFor(accountId) {
    if (!this.enabled || this.core.status !== 'running' || !this.relayPort) return null
    const nodeId = this.state.assignments[accountId]
    if (!nodeId) return null
    const node = this.state.nodes.find((n) => n.id === nodeId)
    if (!node || !node.enabled || node.ok !== true) return null
    if (!this.ports.has(node.id)) return null
    return `http://127.0.0.1:${this.relayPort}/p/${this.relayToken}/${encodeURIComponent(accountId)}/v1`
  }

  /* ---------------------------------------------------------- core */

  async applyCoreConfig() {
    if (this.disposed) return
    if (!this.enabled) { await this.stopCore(); return }
    const nodes = this.state.nodes.filter((n) => n.enabled)
    if (nodes.length === 0) { await this.stopCore(); return }
    try {
      this.core.status = 'starting'
      this.core.lastError = ''
      const bin = await this.core.ensureInstalled((message) => { this.installing.message = message })
      if (!bin) throw new Error('sing-box 未安装')
      const ports = await allocatePorts(nodes.length)
      const config = buildSingBoxConfig(nodes.map((n) => ({ id: n.id, config: n.config })), ports)
      const configPath = join(this.dir, 'sing-box', 'config.json')
      await mkdir(dirname(configPath), { recursive: true })
      await writeFile(configPath, JSON.stringify(config, null, 2), { mode: 0o600 })
      await this.core.check(configPath)
      await this.core.stop()
      this.ports = new Map(nodes.map((n, i) => [n.id, ports[i]]))
      await this.core.start(configPath, ports[0])
    } catch (error) {
      this.core.status = 'error'
      this.core.lastError = String(error?.message ?? error).slice(0, 400)
      this.warn(`dsh-adaption-pool: proxy core: ${this.core.lastError}`)
      throw error
    }
  }

  async stopCore() {
    this.ports = new Map()
    await this.core.stop()
  }

  async installCore() {
    if (this.installing.running) return { started: false }
    this.installing = { running: true, message: '' }
    try {
      const path = await this.core.ensureInstalled((message) => { this.installing.message = message })
      return { started: true, path }
    } finally {
      this.installing.running = false
      this.installing.message = ''
    }
  }

  /* ---------------------------------------------------------- subscription */

  async refreshSubscription() {
    const url = String(this.cfg().proxySubscriptionUrl ?? '').trim()
    if (!url) throw new Error('请先填写代理订阅链接')
    let json
    try {
      const response = await fetch(url, { headers: { 'User-Agent': `sing-box ${CORE_VERSION}` }, redirect: 'follow' })
      if (!response.ok) throw new Error(`订阅请求失败：HTTP ${response.status}`)
      const text = await response.text()
      try { json = JSON.parse(text) } catch { throw new Error('订阅没有返回 sing-box JSON 格式') }
    } catch (error) {
      this.state.fetchError = String(error?.message ?? error).slice(0, 300)
      await this.persist()
      throw error
    }
    let parsed
    try {
      parsed = parseSingBoxSubscription(json)
    } catch (error) {
      this.state.fetchError = String(error?.message ?? error).slice(0, 300)
      await this.persist()
      throw error
    }
    let repaired = { checked: 0, repaired: 0, fixed: [], sampleError: '' }
    try { repaired = await repairPlaintextTls(parsed) } catch { /* probing must never break a refresh */ }
    const fixedNames = new Set(repaired.fixed || [])
    const resetFps = new Set(parsed.filter((n) => fixedNames.has(n.name)).map((n) => nodeFingerprint(n)))
    const merged = mergeSubscriptionNodes(this.state.nodes, parsed, this.state.deleted.map((d) => d.fp), resetFps)
    const assignments = {}
    for (const [accountId, nodeId] of Object.entries(this.state.assignments || {})) {
      const mapped = merged.idMap[nodeId]
      if (mapped) assignments[accountId] = mapped
      else if (merged.nodes.some((n) => n.id === nodeId)) assignments[accountId] = nodeId
    }
    this.state.assignments = assignments
    this.state.nodes = merged.nodes
    this.state.fetchedAt = Date.now()
    this.state.fetchError = ''
    this.state.tlsRepaired = repaired.repaired || 0
    this.state.tlsRepairNote = repaired.repaired > 0 ? '' : (repaired.sampleError || '')
    this.recompute()
    await this.persist()
    if (this.enabled) await this.applyCoreConfig()
    this.startTest()
    return { nodes: this.state.nodes.length, enabled: this.state.nodes.filter((n) => n.enabled).length, deleted: this.state.deleted.length, tlsRepaired: this.state.tlsRepaired }
  }

  async setNodeEnabled(nodeId, enabled) {
    const node = this.state.nodes.find((n) => n.id === nodeId)
    if (!node) throw new Error('节点不存在')
    if (node.enabled === !!enabled) return { changed: false }
    node.enabled = !!enabled
    if (node.enabled) { node.ok = null; node.latencyMs = null; node.fails = 0; node.autoDisabled = false }
    this.recompute()
    await this.persist()
    if (this.enabled) {
      await this.applyCoreConfig()
      if (node.enabled) this.startTestNodes([node.id])
    }
    return { changed: true }
  }

  async setAllEnabled(enabled) {
    const changed = []
    for (const node of this.state.nodes) {
      if (node.enabled !== !!enabled) {
        node.enabled = !!enabled
        if (enabled) {
          node.ok = null; node.latencyMs = null; node.fails = 0; node.autoDisabled = false
          changed.push(node.id)
        }
      }
    }
    this.recompute()
    await this.persist()
    if (this.enabled) {
      await this.applyCoreConfig()
      if (enabled && changed.length > 0) this.startTestNodes(changed)
    }
    return { enabled: this.state.nodes.filter((n) => n.enabled).length }
  }

  /** Enable or disable many nodes at once with a single config rebuild / core restart. */
  async setNodesEnabled(nodeIds, enabled) {
    const wanted = new Set((Array.isArray(nodeIds) ? nodeIds : []).map(String))
    const changed = []
    for (const node of this.state.nodes) {
      if (!wanted.has(node.id) || node.enabled === !!enabled) continue
      node.enabled = !!enabled
      if (node.enabled) {
        node.ok = null; node.latencyMs = null; node.fails = 0; node.autoDisabled = false
        changed.push(node.id)
      }
    }
    if (changed.length === 0 && !Array.from(wanted).some((id) => this.state.nodes.some((n) => n.id === id && n.enabled === !!enabled && n.autoDisabled))) return { changed: 0 }
    for (const node of this.state.nodes) {
      if (wanted.has(node.id) && node.autoDisabled) { node.fails = 0; node.autoDisabled = false }
    }
    this.recompute()
    await this.persist()
    if (this.enabled) {
      await this.applyCoreConfig()
      if (enabled && changed.length > 0) this.startTestNodes(changed)
    }
    return { changed: changed.length }
  }

  /* ---------------------------------------------------------- node list */

  /**
   * Remove nodes from the list and remember their fingerprints, so subscription refreshes skip
   * identical nodes (persistent deletion). Restoring is possible until the record is trimmed.
   */
  async deleteNodes(nodeIds) {
    const wanted = new Set((Array.isArray(nodeIds) ? nodeIds : []).map(String))
    if (wanted.size === 0) return { deleted: 0 }
    const removed = []
    const kept = []
    for (const node of this.state.nodes) {
      if (wanted.has(node.id)) removed.push(node)
      else kept.push(node)
    }
    if (removed.length === 0) return { deleted: 0 }
    const removedFps = new Set(removed.map((n) => n.fingerprint || nodeFingerprint(n)))
    const deleted = this.state.deleted.filter((d) => !removedFps.has(d.fp))
    for (const node of removed) {
      deleted.push({ fp: node.fingerprint || nodeFingerprint(node), name: node.name, type: node.type, config: node.config, deletedAt: Date.now() })
    }
    while (deleted.length > 500) deleted.shift()
    this.state.deleted = deleted
    const removedIds = new Set(removed.map((n) => n.id))
    const assignments = {}
    for (const [accountId, nodeId] of Object.entries(this.state.assignments || {})) {
      if (!removedIds.has(nodeId)) assignments[accountId] = nodeId
    }
    this.state.assignments = assignments
    this.state.nodes = kept
    this.recompute()
    await this.persist()
    if (this.enabled) await this.applyCoreConfig()
    return { deleted: removed.length }
  }

  /** Put previously deleted nodes back into the list (disabled, untested). */
  async restoreNodes(fps) {
    const wanted = new Set((Array.isArray(fps) ? fps : []).map(String))
    if (wanted.size === 0) return { restored: 0 }
    const restored = []
    const keptDeleted = []
    for (const record of this.state.deleted) {
      if (wanted.has(record.fp) && record.config) {
        restored.push({
          id: `r${randomBytes(4).toString('hex')}`,
          name: record.name,
          type: record.type,
          config: record.config,
          fingerprint: record.fp,
          enabled: false,
          ok: null,
          latencyMs: null,
          checkedAt: 0,
          fails: 0,
          autoDisabled: false,
        })
      } else {
        keptDeleted.push(record)
      }
    }
    if (restored.length === 0) return { restored: 0 }
    this.state.deleted = keptDeleted
    this.state.nodes = [...this.state.nodes, ...restored]
    this.recompute()
    await this.persist()
    return { restored: restored.length }
  }

  /* ---------------------------------------------------------- testing */

  startTest() {
    if (this.testing.running) return { started: false }
    this.testAll().catch((error) => this.warn(`dsh-adaption-pool: proxy test: ${error?.message ?? error}`))
    return { started: true }
  }

  /** Fire-and-forget test of specific nodes (used right after enabling them). */
  startTestNodes(nodeIds) {
    if (this.testing.running) return { started: false }
    this.testNodes(nodeIds).catch((error) => this.warn(`dsh-adaption-pool: proxy test: ${error?.message ?? error}`))
    return { started: true }
  }

  /**
   * Manual test: every node, enabled or not. Nodes without a main inbound (disabled nodes, or
   * the whole list while the proxy core is off) are served by a temporary second sing-box
   * process. Consecutive failures auto-disable enabled nodes (applyTestResult).
   */
  async testAll() {
    if (this.testing.running) return { skipped: true }
    const nodes = [...this.state.nodes]
    if (nodes.length === 0) return { total: 0, usable: 0 }
    const mainAlive = this.enabled && this.core.status === 'running'
    const pairs = nodes.map((node) => ({ node, port: mainAlive ? this.ports.get(node.id) : undefined }))
    await this.runTests(pairs)
    this.state.checkedAt = Date.now()
    await this.persist()
    return { total: nodes.length, usable: this.state.nodes.filter((n) => n.ok === true).length }
  }

  /** Periodic check: only the nodes currently assigned to active accounts. */
  async testAssigned() {
    if (this.testing.running) return { skipped: true }
    const assignedIds = new Set(Object.values(this.state.assignments || {}).map(String))
    const pairs = this.state.nodes
      .filter((n) => assignedIds.has(n.id))
      .map((node) => ({ node, port: this.enabled && this.core.status === 'running' ? this.ports.get(node.id) : undefined }))
    if (pairs.length === 0) return { total: 0, usable: 0 }
    await this.runTests(pairs)
    this.state.checkedAt = Date.now()
    await this.persist()
    return { total: pairs.length, usable: this.state.nodes.filter((n) => n.ok === true).length }
  }

  /** Test a specific subset (e.g. the nodes just enabled). */
  async testNodes(nodeIds) {
    if (this.testing.running) return { skipped: true }
    const wanted = new Set((Array.isArray(nodeIds) ? nodeIds : []).map(String))
    const pairs = this.state.nodes
      .filter((n) => wanted.has(n.id))
      .map((node) => ({ node, port: this.enabled && this.core.status === 'running' ? this.ports.get(node.id) : undefined }))
    if (pairs.length === 0) return { total: 0 }
    await this.runTests(pairs)
    await this.persist()
    return { total: pairs.length }
  }

  /**
   * Probe node:port pairs with a small worker pool; results always go through applyTestResult so
   * failure counting / auto-disable stays consistent. Nodes whose port is unknown and that the
   * temporary core could not serve are left untouched instead of being marked failed.
   */
  async runTests(pairs) {
    if (pairs.length === 0) return
    this.testing = { running: true, done: 0, total: pairs.length }
    let rigChild = null
    const rigPorts = new Map()
    let pendingRebuild = false
    try {
      const indirect = pairs.filter((p) => !p.port)
      if (indirect.length > 0) {
        try {
          const bin = await this.core.ensureInstalled((message) => { this.installing.message = message })
          if (!bin) throw new Error('sing-box 未安装')
          const ports = await allocatePorts(indirect.length)
          const config = buildSingBoxConfig(indirect.map((p) => ({ id: p.node.id, config: p.node.config })), ports)
          const configPath = join(this.dir, 'sing-box', 'config.test.json')
          await mkdir(dirname(configPath), { recursive: true })
          await writeFile(configPath, JSON.stringify(config, null, 2), { mode: 0o600 })
          await this.core.check(configPath)
          rigChild = await this.core.startTemporary(configPath, ports[0])
          for (const [i, p] of indirect.entries()) rigPorts.set(p.node.id, ports[i])
        } catch (error) {
          this.warn(`dsh-adaption-pool: temporary test core: ${error?.message ?? error}`)
        }
      }
      let cursor = 0
      const worker = async () => {
        while (cursor < pairs.length) {
          const pair = pairs[cursor++]
          const port = pair.port ?? rigPorts.get(pair.node.id)
          if (!port) { this.testing.done++; continue }
          const started = Date.now()
          let ok = false
          try {
            await testThroughProxy(port, TEST_TIMEOUT_MS)
            ok = true
          } catch { ok = false }
          if (applyTestResult(pair.node, ok, ok ? Date.now() - started : null, Date.now())) pendingRebuild = true
          this.testing.done++
          this.recompute()
        }
      }
      await Promise.all(Array.from({ length: Math.max(1, Math.min(TEST_CONCURRENCY, pairs.length)) }, worker))
    } finally {
      if (rigChild) await this.core.stopTemporary(rigChild).catch(() => {})
      try { await rm(join(this.dir, 'sing-box', 'config.test.json'), { force: true }) } catch { /* ignore */ }
      this.testing.running = false
    }
    if (pendingRebuild) {
      this.warn('dsh-adaption-pool: nodes failed twice, auto-disabled and rebuilding core')
      try { if (this.enabled) await this.applyCoreConfig() } catch { /* status carries the error */ }
    }
  }

  /* ---------------------------------------------------------- precheck */

  setNodeNotice(message, accountId) {
    this.state.nodeNotice = { message, accountId, at: Date.now() }
  }

  clearNodeNotice() {
    this.state.nodeNotice = null
  }

  /**
   * Called before an account starts being used: probe its assigned node; when that fails walk
   * the other enabled nodes (usable-first, then by latency) until one passes, and rebind the
   * account to it. When nothing passes the account falls back to the direct native IP with a
   * notice the UI can show. Never throws.
   */
  async precheckAccount(accountId) {
    try {
      const account = (this.getAccounts?.() ?? []).find((a) => a && a.id === accountId)
      if (!account || !account.enabled || typeof account.apiKey !== 'string' || account.apiKey === '') {
        return { mode: 'direct', reason: 'account_inactive' }
      }
      if (!this.enabled) return { mode: 'direct', reason: 'proxy_disabled' }
      if (this.testing.running) return { mode: 'unknown', reason: 'testing' }
      if (this.core.status !== 'running') {
        try {
          await this.applyCoreConfig()
        } catch (error) {
          this.setNodeNotice(`代理内核启动失败，账号「${account.name || account.id}」暂时直连：${String(error?.message ?? error).slice(0, 160)}`, accountId)
          return { mode: 'direct', reason: 'core_error' }
        }
        if (this.core.status !== 'running') return { mode: 'direct', reason: 'core_error' }
      }
      this.recompute()
      const assignedId = this.state.assignments[accountId]
      const enabledNodes = this.state.nodes.filter((n) => n.enabled)
      const byId = new Map(enabledNodes.map((n) => [n.id, n]))
      const candidates = []
      const push = (node) => {
        if (node && !candidates.includes(node) && candidates.length < 5) candidates.push(node)
      }
      push(assignedId ? byId.get(assignedId) : null)
      for (const node of [...enabledNodes].sort((x, y) =>
        ((x.ok === true ? 0 : 1) - (y.ok === true ? 0 : 1)) || ((x.latencyMs ?? Infinity) - (y.latencyMs ?? Infinity)))) {
        push(node)
      }
      if (candidates.length === 0) {
        this.setNodeNotice(`没有已启用的节点，账号「${account.name || account.id}」直连（原生 IP）`, accountId)
        return { mode: 'direct', reason: 'no_enabled_nodes' }
      }
      let usable = null
      for (const node of candidates) {
        const port = this.ports.get(node.id)
        if (!port) continue
        const started = Date.now()
        let ok = false
        try {
          await testThroughProxy(port, PRECHECK_TIMEOUT_MS)
          ok = true
        } catch { ok = false }
        if (applyTestResult(node, ok, ok ? Date.now() - started : null, Date.now())) {
          try { if (this.enabled) await this.applyCoreConfig() } catch { /* status carries the error */ }
          this.recompute()
        }
        if (ok) { usable = node; break }
      }
      if (usable) {
        const switched = this.state.assignments[accountId] !== usable.id
        if (switched) {
          this.state.assignments[accountId] = usable.id
          this.recompute()
        }
        this.clearNodeNotice()
        await this.persist()
        return { mode: 'proxy', nodeId: usable.id, nodeName: usable.name, latencyMs: usable.latencyMs, switched }
      }
      this.setNodeNotice(`所有已启用节点均不可用，账号「${account.name || account.id}」已回退直连（原生 IP）`, accountId)
      await this.persist()
      return { mode: 'direct', reason: 'no_usable_nodes' }
    } catch (error) {
      this.warn(`dsh-adaption-pool: precheck failed: ${error?.message ?? error}`)
      return { mode: 'unknown', reason: 'error' }
    }
  }

  /* ---------------------------------------------------------- lifecycle */

  async start() {
    await this.load()
    await this.ensureRelay()
    this.schedule()
    if (this.enabled) {
      try { await this.applyCoreConfig() } catch { /* status carries the error */ }
    }
  }

  schedule() {
    if (this.timer) { clearInterval(this.timer); this.timer = null }
    const minutes = Math.max(1, Number(this.cfg().proxyCheckMinutes) || 10)
    this.timer = setInterval(() => {
      if (this.disposed) return
      if (!this.enabled || this.core.status !== 'running' || this.testing.running) return
      if (Object.keys(this.state.assignments || {}).length === 0) return
      this.testAssigned().catch((error) => this.warn(`dsh-adaption-pool: periodic proxy test: ${error?.message ?? error}`))
    }, minutes * 60_000)
    this.timer.unref?.()
  }

  async reconfigure() {
    this.schedule()
    this.recompute()
    await this.persist()
    if (this.enabled) await this.applyCoreConfig()
    else await this.stopCore()
  }

  async dispose() {
    this.disposed = true
    if (this.timer) { clearInterval(this.timer); this.timer = null }
    try { this.relayServer?.close() } catch { /* ignore */ }
    this.relayServer = null
    await this.core.stop().catch(() => {})
    await this.persist().catch(() => {})
  }

  /* ---------------------------------------------------------- status */

  status() {
    const cfg = this.cfg()
    let host = ''
    try { host = new URL(String(cfg.proxySubscriptionUrl ?? '')).host } catch { host = '' }
    const accounts = (this.getAccounts?.() ?? []).filter((a) => a && a.enabled && typeof a.apiKey === 'string' && a.apiKey !== '')
    const byId = new Map(this.state.nodes.map((n) => [n.id, n]))
    return {
      enabled: cfg.proxyEnabled === true,
      checkMinutes: Number(cfg.proxyCheckMinutes) || 10,
      corePathSet: String(cfg.proxyCorePath ?? '').trim() !== '',
      subscription: {
        set: String(cfg.proxySubscriptionUrl ?? '').trim() !== '',
        host,
        fetchedAt: this.state.fetchedAt,
        error: this.state.fetchError,
        nodeCount: this.state.nodes.length,
        tlsRepaired: this.state.tlsRepaired || 0,
        tlsRepairNote: this.state.tlsRepairNote || '',
      },
      core: { status: this.core.status, version: this.core.version, lastError: this.core.lastError, mirror: this.core.lastMirror },
      nodes: displayOrder(this.state.nodes).map((n) => ({
        id: n.id, name: n.name, type: n.type, enabled: n.enabled, ok: n.ok, latencyMs: n.latencyMs, checkedAt: n.checkedAt, fails: n.fails || 0, autoDisabled: n.autoDisabled === true,
      })),
      deleted: this.state.deleted.map((d) => ({ fp: d.fp, name: d.name, type: d.type, deletedAt: d.deletedAt })),
      nodeNotice: this.enabled ? this.state.nodeNotice : null,
      assignments: accounts.map((a) => {
        const nodeId = this.state.assignments[a.id]
        const node = nodeId ? byId.get(nodeId) : null
        return node
          ? { accountId: a.id, accountName: a.name || a.id, nodeId: node.id, nodeName: node.name, latencyMs: node.latencyMs }
          : { accountId: a.id, accountName: a.name || a.id, direct: true }
      }),
      alert: this.enabled ? this.state.alert : null,
      testing: { ...this.testing },
      installing: { ...this.installing },
      checkedAt: this.state.checkedAt,
    }
  }
}
