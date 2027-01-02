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
import { chmod, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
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
    this.version = CORE_VERSION
    this.child = null
    this.logStream = null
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
    onProgress?.(`下载 sing-box ${CORE_VERSION}…`)
    const url = `https://github.com/SagerNet/sing-box/releases/download/v${CORE_VERSION}/${asset.file}`
    const response = await fetch(url, { headers: { 'User-Agent': `dsh-adaption-pool/${CORE_VERSION}` }, redirect: 'follow' })
    if (!response.ok) throw new Error(`下载 sing-box 失败：HTTP ${response.status}`)
    const buf = Buffer.from(await response.arrayBuffer())
    const digest = createHash('sha256').update(buf).digest('hex')
    if (digest !== asset.sha256) throw new Error('sing-box 下载校验失败（SHA256 不匹配）')
    onProgress?.('解压 sing-box…')
    const binary = asset.file.endsWith('.zip')
      ? extractFromZip(buf, /(^|\/)sing-box(\.exe)?$/)
      : extractFromTarGz(buf, /(^|\/)sing-box$/)
    if (!binary || binary.length === 0) throw new Error('sing-box 压缩包中没有找到可执行文件')
    const target = this.binaryPath()
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, binary, { mode: 0o755 })
    if (process.platform !== 'win32') { try { await chmod(target, 0o755) } catch { /* best effort */ } }
    return target
  }

  async check(configPath) {
    const bin = await this.ensureInstalled()
    const result = await runProcess(bin, ['check', '-c', configPath], 20000)
    if (result.code !== 0) throw new Error(`sing-box 配置校验失败：${(result.stderr || result.stdout || '').trim().slice(-300)}`)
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
    this.state = { nodes: [], fetchedAt: 0, fetchError: '', assignments: {}, alert: null, checkedAt: 0, tlsRepaired: 0, tlsRepairNote: '' }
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
            enabled: n.enabled === true,
            ok: typeof n.ok === 'boolean' ? n.ok : null,
            latencyMs: typeof n.latencyMs === 'number' ? n.latencyMs : null,
            checkedAt: Number(n.checkedAt) || 0,
          }))
        this.state.fetchedAt = Number(raw.fetchedAt) || 0
        this.state.fetchError = typeof raw.fetchError === 'string' ? raw.fetchError : ''
        this.state.assignments = raw.assignments && typeof raw.assignments === 'object' ? raw.assignments : {}
        this.state.checkedAt = Number(raw.checkedAt) || 0
        this.state.tlsRepaired = Number(raw.tlsRepaired) || 0
        this.state.tlsRepairNote = typeof raw.tlsRepairNote === 'string' ? raw.tlsRepairNote : ''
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
    const oldNameById = new Map(this.state.nodes.map((n) => [n.id, n.name]))
    const oldByName = new Map(this.state.nodes.map((n) => [n.name, n]))
    const newIdByName = new Map(parsed.map((n) => [n.name, n.id]))
    const remapped = {}
    for (const [accountId, nodeId] of Object.entries(this.state.assignments || {})) {
      const name = oldNameById.get(nodeId)
      if (name && newIdByName.has(name)) remapped[accountId] = newIdByName.get(name)
    }
    this.state.assignments = remapped
    this.state.nodes = parsed.map((n) => {
      const old = oldByName.get(n.name)
      return {
        id: n.id,
        name: n.name,
        type: n.type,
        config: n.config,
        enabled: old ? old.enabled : false,
        ok: old && !fixedNames.has(n.name) ? old.ok : null,
        latencyMs: old && !fixedNames.has(n.name) ? old.latencyMs : null,
        checkedAt: old ? old.checkedAt : 0,
      }
    })
    this.state.fetchedAt = Date.now()
    this.state.fetchError = ''
    this.state.tlsRepaired = repaired.repaired || 0
    this.state.tlsRepairNote = repaired.repaired > 0 ? '' : (repaired.sampleError || '')
    this.recompute()
    await this.persist()
    if (this.enabled) await this.applyCoreConfig()
    if (this.state.nodes.some((n) => n.enabled)) this.startTest()
    return { nodes: this.state.nodes.length, enabled: this.state.nodes.filter((n) => n.enabled).length, tlsRepaired: this.state.tlsRepaired }
  }

  async setNodeEnabled(nodeId, enabled) {
    const node = this.state.nodes.find((n) => n.id === nodeId)
    if (!node) throw new Error('节点不存在')
    if (node.enabled === !!enabled) return { changed: false }
    node.enabled = !!enabled
    if (node.enabled) { node.ok = null; node.latencyMs = null }
    this.recompute()
    await this.persist()
    if (this.enabled) {
      await this.applyCoreConfig()
      if (node.enabled) this.startTest()
    }
    return { changed: true }
  }

  async setAllEnabled(enabled) {
    for (const node of this.state.nodes) {
      if (node.enabled !== !!enabled) {
        node.enabled = !!enabled
        if (enabled) { node.ok = null; node.latencyMs = null }
      }
    }
    this.recompute()
    await this.persist()
    if (this.enabled) {
      await this.applyCoreConfig()
      if (enabled) this.startTest()
    }
    return { enabled: this.state.nodes.filter((n) => n.enabled).length }
  }

  /** Enable or disable many nodes at once with a single config rebuild / core restart. */
  async setNodesEnabled(nodeIds, enabled) {
    const wanted = new Set((Array.isArray(nodeIds) ? nodeIds : []).map(String))
    let changed = 0
    for (const node of this.state.nodes) {
      if (!wanted.has(node.id) || node.enabled === !!enabled) continue
      node.enabled = !!enabled
      if (node.enabled) { node.ok = null; node.latencyMs = null }
      changed++
    }
    if (changed === 0) return { changed: 0 }
    this.recompute()
    await this.persist()
    if (this.enabled) {
      await this.applyCoreConfig()
      if (enabled && this.state.nodes.some((n) => n.enabled && n.ok === null)) this.startTest()
    }
    return { changed }
  }

  /* ---------------------------------------------------------- testing */

  startTest() {
    if (this.testing.running) return { started: false }
    this.testEnabled().catch((error) => this.warn(`dsh-adaption-pool: proxy test: ${error?.message ?? error}`))
    return { started: true }
  }

  async testEnabled() {
    if (this.testing.running) return { skipped: true }
    if (!this.enabled) throw new Error('代理未启用')
    if (this.core.status !== 'running') throw new Error('代理内核未运行')
    const nodes = this.state.nodes.filter((n) => n.enabled)
    this.testing = { running: true, done: 0, total: nodes.length }
    try {
      let cursor = 0
      const worker = async () => {
        while (cursor < nodes.length) {
          const node = nodes[cursor++]
          const port = this.ports.get(node.id)
          let ok = false
          let latencyMs = null
          if (port) {
            const started = Date.now()
            try {
              await testThroughProxy(port, TEST_TIMEOUT_MS)
              ok = true
              latencyMs = Date.now() - started
            } catch { ok = false }
          }
          node.ok = ok
          node.latencyMs = ok ? latencyMs : null
          node.checkedAt = Date.now()
          this.testing.done++
          this.recompute()
        }
      }
      await Promise.all(Array.from({ length: Math.max(1, Math.min(TEST_CONCURRENCY, nodes.length)) }, worker))
      this.state.checkedAt = Date.now()
      await this.persist()
      return { total: nodes.length, usable: nodes.filter((n) => n.ok === true).length }
    } finally {
      this.testing.running = false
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
      if (!this.state.nodes.some((n) => n.enabled)) return
      this.testEnabled().catch((error) => this.warn(`dsh-adaption-pool: periodic proxy test: ${error?.message ?? error}`))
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
      core: { status: this.core.status, version: this.core.version, lastError: this.core.lastError },
      nodes: displayOrder(this.state.nodes).map((n) => ({
        id: n.id, name: n.name, type: n.type, enabled: n.enabled, ok: n.ok, latencyMs: n.latencyMs, checkedAt: n.checkedAt,
      })),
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
