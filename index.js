/**
 * dsh-adaption-connect — host half.
 *
 * Registers one DSH provider (`adaption`) whose requests are served by a pool
 * of Adaption API keys. Requests use pi-ai's OpenAI Responses API
 * implementation and fail over to the next account when the current one is
 * exhausted (quota), rate limited, rejected (auth), or down. A rate-limited
 * pool waits for the nearest cooldown (bounded) and retries once before giving
 * up.
 *
 * Configuration (accounts with API keys, selection strategy, default reasoning
 * depth, quota cooldown, model catalog) lives in DSH settings, stored in the
 * profile's cordis.patch.yml under this plugin's entry — the same place
 * WorkBuddy keeps its settings. Runtime measurements (per-account usage
 * estimates and health/cooldowns) live in $DSH_HOME/adaption-connect/state.json so
 * saving settings never overwrites them.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { chmod, mkdir, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { createProvider } from '@earendil-works/pi-ai'
import { openAIResponsesApi } from '@earendil-works/pi-ai/api/openai-responses.lazy'
import { LlmAdapter, LlmError, resolveRetryPolicy } from '@deepseek-ai/dsh-llm'
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai'
import z from '@deepseek-ai/schemastery'

export const name = 'dsh-adaption-connect'
export const inject = ['llm', 'settings']

const PROVIDER_ID = 'adaption'
const PROVIDER_NAME = 'Adaption'
const BASE_URL = 'https://api.prod.adaptionlabs.ai/api/v1'
const STATE_VERSION = 2
const DEFAULT_SETTINGS_NS = 'dsh-adaption-connect'
// Renamed from dsh-adaption-pool; settings and runtime state from that release are migrated on first load.
const LEGACY_SETTINGS_NS = 'dsh-adaption-pool'
const LEGACY_STATE_DIR_NAME = 'adaption-pool'

const ROUTE_STATUS = '/plugins/dsh-adaption-connect/status'
const ROUTE_ACTION = '/plugins/dsh-adaption-connect/action'
const CREDENTIAL_REF = 'ADAPTIONLABS_API_KEY'

const EFFORTS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
const EFFORT_LABELS = {
  off: 'Off',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'X-High',
  max: 'Max',
}
const EFFORT_SET = new Set(EFFORTS)

/** Reasoning levels a model genuinely accepts, by provider/family (ids may carry a dated suffix such as -1017). */
function effortsForModel(modelId) {
  const id = String(modelId || '').trim().toLowerCase()
  if (id.startsWith('deepseek')) return ['low', 'medium', 'high']
  return [...EFFORTS]
}

/** Hosted Adaption models with published credit prices and limits (per 1M tokens, credits). */
const BUILTIN_MODELS = [
  { id: 'gemma-4-31b-it', name: 'Gemma 4 31B IT', input: ['text', 'image'], contextWindow: 256000, price: { input: 0.09, cachedInput: 0.05, output: 0.34 } },
  { id: 'glm-5.2', name: 'GLM-5.2', input: ['text'], contextWindow: 786432, price: { input: 1.4, cachedInput: 0.26, output: 4.4 } },
  { id: 'qwen3.5-397b', name: 'Qwen3.5 397B', input: ['text', 'image'], contextWindow: 131072, price: { input: 0.55, cachedInput: 0.23, output: 3.5 } },
  { id: 'gemma-4-26b-a4b-it', name: 'Gemma 4 26B A4B IT', input: ['text', 'image'], contextWindow: 256000, price: { input: 0.077, cachedInput: 0.043, output: 0.26 } },
  { id: 'qwen4-35b-a3b', name: 'Qwen4 35B A3B', input: ['text', 'image'], contextWindow: 1048576, price: { input: 0.06, cachedInput: 0.003, output: 0.36 } },
  { id: 'deepseek-v4.1-flash-1017', name: 'DeepSeek V4.1 Flash', input: ['text', 'image'], contextWindow: 1048576, price: { input: 0.3, cachedInput: 0.006, output: 1.2 } },
  { id: 'glm-5.3-flash', name: 'GLM-5.3 Flash', input: ['text', 'image'], contextWindow: 1048576, price: { input: 0.15, cachedInput: 0.03, output: 0.5 } },
  { id: 'nemotron-SEA-LION-v4.8-120b-a12b', name: 'Nemotron SEA-LION v4.8 120B A12B', input: ['text'], contextWindow: 262144, price: { input: 0.08, cachedInput: 0.016, output: 0.45 } },
  { id: 'qwen-SEA-LION-v5-397b-a17b-plus', name: 'Qwen SEA-LION v5 397B A17B Plus', input: ['text', 'image'], contextWindow: 262144, price: { input: 0.55, cachedInput: 0.23, output: 3.5 } },
]
const BUILTIN_BY_ID = new Map(BUILTIN_MODELS.map((m) => [m.id, m]))
const ZERO_PRICE = { input: 0, cachedInput: 0, output: 0 }
/** Highest context any hosted Adaption model allows; used when a catalog entry carries no limit. */
const FALLBACK_CONTEXT_WINDOW = 1048576
// Adaption's /responses endpoint answers 429 "Inference rate limit reached" when
// max_output_tokens is very large (262144 and up). Keep output budgets under that.
const MAX_OUTPUT_TOKENS = 131072
function maxOutputTokensFor(entry, meta, contextWindow) {
  const wanted = num(entry?.maxTokens) || meta?.contextWindow || contextWindow
  return Math.max(1, Math.min(MAX_OUTPUT_TOKENS, wanted, contextWindow))
}

const IMAGE_BUDGETS = {
  maxRequestImages: 1e6,
  imageOffloadCountQuantum: 1e6,
  maxRequestImageBytes: 20971520,
  requestImagePixelBudget: 4194304,
  maxImageBytes: 1048576,
  requestImageBudgetCount: 14,
}

const INERT_AUTH = {
  credentials: {
    async read() { return undefined },
    async list() { return [] },
    async modify() { throw new Error('dsh-adaption-connect has no pi-ai credential lifecycle') },
    async delete() { return false },
  },
  authContext: {
    async env() { return undefined },
    async fileExists() { return false },
  },
}

/* ------------------------------------------------------------ config schema */

function asVolatile(schema) {
  return typeof schema?.volatile === 'function' ? schema.volatile() : schema
}

const accountSchema = z.object({
  id: z.string().required(),
  name: z.string().default(''),
  apiKey: z.string().role('secret').default(''),
  enabled: z.boolean().default(true),
  creditTopUp: z.number().min(0).default(0),
})

const catalogModelSchema = z.object({
  id: z.string().required(),
  name: z.string().default(''),
  contextWindow: z.number().step(1).min(1),
  maxTokens: z.number().step(1).min(1),
})

/** Plugin configuration kept in DSH settings (profile cordis.patch.yml). */
export const Config = z.object({
  accounts: asVolatile(z.array(accountSchema).default([]).description('Adaption API key pool. Order is the failover order (drag to reorder in Settings → Adaption).')),
  strategy: asVolatile(z.union([z.const('fill-first'), z.const('round-robin')]).default('fill-first').description('Account selection: fill-first uses the first account until it is exhausted or fails; round-robin advances after each successful request.')),
  defaultEffort: asVolatile(z.union([z.const('auto'), ...EFFORTS.map((id) => z.const(id))]).default('auto').description('Default reasoning depth for Adaption models; auto omits it and lets Adaption decide.')),
  quotaCooldownMinutes: asVolatile(z.number().min(1).max(1440).default(30).description('Minutes an account is skipped after its credits are exhausted (402/quota error).')),
  contextWindowK: asVolatile(z.number().min(1).max(4096).default(512).description('Context size reported for Adaption models, in K tokens (default 512). Capped per model at the maximum the model accepts.')),
  models: asVolatile(z.array(catalogModelSchema).default([]).description('Model catalog last fetched from Adaption /models?type=hosted. Empty means the built-in list.')),
})

/* ---------------------------------------------------------------- helpers */

function num(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

function round6(value) {
  return Math.round(value * 1e6) / 1e6
}

function clampText(value, max) {
  const text = typeof value === 'string' ? value : ''
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function cleanName(value) {
  return clampText(typeof value === 'string' ? value.trim() : '', 60)
}

function unwrapValue(value) {
  if (value && typeof value === 'object' && typeof value.get === 'function') {
    try { return unwrapValue(value.get()) } catch { return undefined }
  }
  if (Array.isArray(value)) return value.map(unwrapValue)
  if (value && typeof value === 'object') {
    const out = {}
    for (const key of Object.keys(value)) out[key] = unwrapValue(value[key])
    return out
  }
  return value
}

function dshHome() {
  return process.env.DSH_HOME && process.env.DSH_HOME.trim() !== ''
    ? process.env.DSH_HOME.trim()
    : join(homedir(), '.dsh')
}

function stateDir() {
  return join(dshHome(), 'adaption-connect')
}

function stateFile() {
  return join(stateDir(), 'state.json')
}

/** Runtime state written by the pre-rename release (dsh-adaption-pool); read once when migrating. */
function legacyStateFile() {
  return join(dshHome(), LEGACY_STATE_DIR_NAME, 'state.json')
}

function freshUsage() {
  return { requests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, estimatedCredits: 0 }
}

function freshHealth() {
  return {
    state: 'ok',
    cooldownUntil: 0,
    authFailed: false,
    lastError: '',
    lastFailureAt: 0,
    lastSuccessAt: 0,
    lastCheckAt: 0,
    lastLatencyMs: null,
    lastUsedAt: 0,
  }
}

function normalizeUsage(raw) {
  const usage = { ...freshUsage(), ...(raw && typeof raw === 'object' ? raw : {}) }
  for (const key of ['requests', 'inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens']) usage[key] = num(usage[key])
  usage.estimatedCredits = num(usage.estimatedCredits)
  return usage
}

function normalizeHealth(raw) {
  const health = { ...freshHealth(), ...(raw && typeof raw === 'object' ? raw : {}) }
  health.cooldownUntil = num(health.cooldownUntil)
  health.authFailed = health.authFailed === true
  health.lastError = clampText(typeof health.lastError === 'string' ? health.lastError : '', 400)
  health.lastFailureAt = num(health.lastFailureAt)
  health.lastSuccessAt = num(health.lastSuccessAt)
  health.lastCheckAt = num(health.lastCheckAt)
  health.lastUsedAt = num(health.lastUsedAt)
  health.lastLatencyMs = typeof health.lastLatencyMs === 'number' && Number.isFinite(health.lastLatencyMs) ? health.lastLatencyMs : null
  if (typeof health.state !== 'string' || health.state === '') health.state = 'ok'
  return health
}

function normalizeConfigAccount(raw, index) {
  if (!raw || typeof raw !== 'object') return null
  const apiKey = typeof raw.apiKey === 'string' ? raw.apiKey.trim() : ''
  if (apiKey === '') return null
  const topUp = Number(raw.creditTopUp)
  return {
    id: typeof raw.id === 'string' && raw.id.trim() !== '' ? raw.id.trim() : randomUUID(),
    name: cleanName(raw.name) || `Account ${index + 1}`,
    apiKey,
    enabled: raw.enabled !== false,
    creditTopUp: Number.isFinite(topUp) && topUp > 0 ? topUp : 0,
  }
}

function normalizeConfig(raw) {
  const source = unwrapValue(raw) ?? {}
  const accounts = []
  const seen = new Set()
  for (const [index, item] of (Array.isArray(source.accounts) ? source.accounts : []).entries()) {
    const account = normalizeConfigAccount(item, index)
    if (!account || seen.has(account.id)) continue
    seen.add(account.id)
    accounts.push(account)
  }
  const minutes = Number(source.quotaCooldownMinutes)
  const contextWindowK = Number(source.contextWindowK)
  const models = (Array.isArray(source.models) ? source.models : [])
    .map((m) => {
      const entry = { id: typeof m?.id === 'string' ? m.id.trim() : '', name: clampText(typeof m?.name === 'string' ? m.name.trim() : '', 120) }
      if (num(m?.contextWindow) > 0) entry.contextWindow = Math.floor(num(m.contextWindow))
      if (num(m?.maxTokens) > 0) entry.maxTokens = Math.floor(num(m.maxTokens))
      return entry
    })
    .filter((m) => m.id !== '')
  return {
    accounts,
    strategy: source.strategy === 'round-robin' ? 'round-robin' : 'fill-first',
    defaultEffort: source.defaultEffort !== 'auto' && EFFORT_SET.has(source.defaultEffort) ? source.defaultEffort : 'auto',
    quotaCooldownMinutes: Number.isFinite(minutes) && minutes > 0 ? Math.min(minutes, 1440) : 30,
    contextWindowK: Number.isFinite(contextWindowK) && contextWindowK > 0 ? Math.min(contextWindowK, 4096) : 512,
    models,
  }
}

function freshRuntime() {
  return { version: STATE_VERSION, usage: {}, health: {}, cursor: 0, lastRefreshAt: 0, lastRefreshError: '' }
}

function loadRuntimeFile(file) {
  try {
    if (!existsSync(file)) return null
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    return raw && typeof raw === 'object' ? raw : null
  } catch {
    return null
  }
}

function costCredits(modelId, usage) {
  const price = BUILTIN_BY_ID.get(modelId)?.price ?? ZERO_PRICE
  const input = num(usage?.inputTokens)
  const output = num(usage?.outputTokens)
  const cacheRead = num(usage?.cacheReadTokens)
  const cacheWrite = num(usage?.cacheWriteTokens)
  return (input * price.input + (cacheRead + cacheWrite) * price.cachedInput + output * price.output) / 1e6
}

function describeError(error) {
  if (!error) return 'unknown error'
  if (error.name === 'TimeoutError' || error.name === 'AbortError') return 'Request timed out'
  const cause = error.cause && typeof error.cause.message === 'string' ? error.cause.message : ''
  return clampText(cause || (typeof error.message === 'string' ? error.message : String(error)), 300)
}

function describeApiError(status, text) {
  let message = ''
  try {
    const body = JSON.parse(text)
    message = body?.error?.message
      ?? (typeof body?.error === 'string' ? body.error : '')
      ?? body?.message
      ?? ''
  } catch {
    message = typeof text === 'string' ? text : ''
  }
  message = clampText(String(message || text || '').replace(/\s+/g, ' ').trim(), 300)
  return `HTTP ${status}${message ? `: ${message}` : ''}`
}

async function safeText(response) {
  try { return await response.text() } catch { return '' }
}

function retryAfterMsOf(response) {
  const header = response.headers?.get?.('retry-after')
  if (!header) return undefined
  const seconds = Number(header)
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000)
  const date = Date.parse(header)
  if (Number.isFinite(date)) return Math.max(0, date - Date.now())
  return undefined
}

/** Classify a DSH LlmFailure (or a synthetic probe failure) into an account-health action. */
function classifyFailure(failure) {
  const message = typeof failure?.message === 'string' && failure.message !== '' ? failure.message : 'upstream request failed'
  const status = typeof failure?.status === 'number'
    ? failure.status
    : Number(/^(\d{3})\b/.exec(message)?.[1] ?? 0)
  const code = typeof failure?.code === 'string' ? failure.code : ''
  const retryAfterMs = num(failure?.providerRetryAfterMs) || undefined
  const lower = message.toLowerCase()

  if (code === 'AUTH' || status === 401 || status === 403 || /invalid.*api.?key|unauthori[sz]ed|authentication failed|forbidden/.test(lower)) {
    return { kind: 'auth', retryable: true, message, status, retryAfterMs }
  }
  if (code === 'QUOTA' || code === 'ACCOUNT_QUOTA' || status === 402 || /quota|credit|balance|insufficient[ _-]?funds?|out of credits/.test(lower)) {
    return { kind: 'quota', retryable: true, message, status, retryAfterMs }
  }
  if (code === 'RATE_LIMIT' || status === 429 || /rate.?limit|too many requests|throttl/.test(lower)) {
    return { kind: 'rate', retryable: true, message, status, retryAfterMs }
  }
  if (code === 'CONTEXT_WINDOW_EXCEEDED' || code === 'INVALID_REQUEST' || code === 'UNSUPPORTED_OPTION' || code === 'UNSUPPORTED_REASONING_EFFORT' || status === 400 || status === 404 || status === 413 || status === 422) {
    return { kind: 'permanent', retryable: false, message, status, retryAfterMs }
  }
  if (code === 'SERVER' || code === 'TIMEOUT' || code === 'TRANSPORT' || code === 'STREAM_CLOSED' || code === 'EMPTY_RESPONSE' || code === 'INVALID_TOOL_ARGUMENTS' || code === 'PI_AI_ERROR' || status >= 500 || status === 408) {
    return { kind: 'transient', retryable: true, message, status, retryAfterMs }
  }
  return { kind: 'permanent', retryable: false, message, status, retryAfterMs }
}

function failureFromError(error) {
  if (error && typeof error === 'object' && error.failure && typeof error.failure === 'object') return error.failure
  return {
    code: typeof error?.code === 'string' ? error.code : 'SERVER',
    message: clampText(typeof error?.message === 'string' ? error.message : String(error), 400),
  }
}

function finishError(failure) {
  return { type: 'finish', reason: { kind: 'error', failure } }
}

function finishAborted() {
  return { type: 'finish', reason: { kind: 'aborted', failure: { code: 'ABORTED', message: 'Adaption request was aborted' } } }
}

function sleepAbortable(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) { resolve(false); return }
    let settled = false
    const onAbort = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(false)
    }
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      try { signal?.removeEventListener?.('abort', onAbort) } catch { /* ignore */ }
      resolve(true)
    }, Math.max(0, ms))
    try { signal?.addEventListener?.('abort', onAbort, { once: true }) } catch { /* ignore */ }
  })
}

/* -------------------------------------------------------------------- pool */

class AdaptionPool {
  constructor(options = {}) {
    this.logger = options.logger
    this.getAttachments = options.getAttachments
    this.file = options.file ?? stateFile()
    this.writeConfig = options.writeConfig
    this.settingsNs = options.settingsNs
    this.pendingConfigWrite = false
    this.saveChain = Promise.resolve()
    this.writeChain = Promise.resolve()
    this.onCatalogChanged = undefined

    const raw = loadRuntimeFile(this.file) ?? (options.file ? null : loadRuntimeFile(legacyStateFile()))
    const migratedState = raw !== null && !existsSync(this.file)
    const runtime = freshRuntime()
    let legacyAccounts = null
    if (raw && Array.isArray(raw.accounts)) {
      // Legacy v1 state: accounts with embedded api keys/usage/health.
      legacyAccounts = raw.accounts
      for (const a of raw.accounts) {
        if (!a || typeof a !== 'object' || typeof a.id !== 'string' || a.id === '') continue
        runtime.usage[a.id] = normalizeUsage(a.usage)
        runtime.health[a.id] = normalizeHealth(a.health)
      }
      runtime.cursor = Number.isFinite(raw.cursor) ? Math.trunc(raw.cursor) : 0
      runtime.lastRefreshAt = num(raw.lastRefreshAt)
      runtime.lastRefreshError = clampText(typeof raw.lastRefreshError === 'string' ? raw.lastRefreshError : '', 400)
    } else if (raw) {
      for (const [id, usage] of Object.entries(raw.usage && typeof raw.usage === 'object' ? raw.usage : {})) runtime.usage[id] = normalizeUsage(usage)
      for (const [id, health] of Object.entries(raw.health && typeof raw.health === 'object' ? raw.health : {})) runtime.health[id] = normalizeHealth(health)
      runtime.cursor = Number.isFinite(raw.cursor) ? Math.trunc(raw.cursor) : 0
      runtime.lastRefreshAt = num(raw.lastRefreshAt)
      runtime.lastRefreshError = clampText(typeof raw.lastRefreshError === 'string' ? raw.lastRefreshError : '', 400)
    }
    this.runtime = runtime

    let config = normalizeConfig(options.initialConfig)
    if (config.accounts.length === 0 && legacyAccounts && legacyAccounts.length > 0) {
      const migrated = normalizeConfig({ accounts: legacyAccounts })
      if (migrated.accounts.length > 0) {
        config = { ...config, accounts: migrated.accounts }
        this.pendingConfigWrite = true
      }
    }
    this.config = config
    // Runtime state carried over from the pre-rename folder: write it once under the new path.
    if (migratedState) this.persist()
  }

  warn(message) {
    try { this.logger?.warn?.(message) } catch { /* logging must never break requests */ }
  }

  /* ------------------------------------------------------------ persistence */

  persist() {
    const snapshot = JSON.stringify(this.runtime, null, 2)
    const file = this.file
    this.saveChain = this.saveChain
      .then(async () => {
        await mkdir(dirname(file), { recursive: true })
        const tmp = `${file}.${randomUUID()}.tmp`
        await writeFile(tmp, snapshot, { encoding: 'utf8', mode: 0o600 })
        await rename(tmp, file)
        try { await chmod(file, 0o600) } catch { /* best effort on platforms without chmod */ }
      })
      .catch((error) => {
        this.warn(`dsh-adaption-connect: failed to save state: ${error?.message ?? error}`)
      })
    return this.saveChain
  }

  commitConfig() {
    const write = typeof this.writeConfig === 'function' ? this.writeConfig : undefined
    if (!write) return Promise.resolve()
    const snapshot = JSON.parse(JSON.stringify(this.config))
    const run = async () => { await write(snapshot) }
    const promise = this.writeChain.then(run, run)
    this.writeChain = promise.then(() => undefined, () => undefined)
    return promise
  }

  async applyConfigChange(mutator) {
    const before = JSON.stringify(this.config)
    try {
      mutator(this.config)
      await this.commitConfig()
    } catch (error) {
      try { this.config = normalizeConfig(JSON.parse(before)) } catch { /* keep mutated config */ }
      throw error
    }
    return this.config
  }

  /* ------------------------------------------------------------- runtime */

  usageOf(id) {
    let usage = this.runtime.usage[id]
    if (!usage) { usage = freshUsage(); this.runtime.usage[id] = usage }
    return usage
  }

  healthOf(id) {
    let health = this.runtime.health[id]
    if (!health) { health = freshHealth(); this.runtime.health[id] = health }
    return health
  }

  accounts() {
    return this.config.accounts
  }

  effectiveModels() {
    const list = Array.isArray(this.config.models) ? this.config.models : []
    if (list.length > 0) return list
    return BUILTIN_MODELS.map((m) => ({ id: m.id, name: m.name, contextWindow: m.contextWindow, maxTokens: m.contextWindow }))
  }

  findAccount(id) {
    const account = this.config.accounts.find((a) => a.id === id)
    if (!account) throw new Error('Account not found')
    return account
  }

  accountUsable(account, now) {
    return account.enabled && typeof account.apiKey === 'string' && account.apiKey !== '' && this.healthOf(account.id).authFailed !== true
  }

  /**
   * Ready accounts for one request, in order. Cooling accounts (rate limit,
   * quota, transient failure) are skipped; `nextReadyAt()` tells when the
   * earliest one comes back so the stream can wait before giving up.
   */
  orderedCandidates(now = Date.now()) {
    const accounts = this.config.accounts
    const usable = accounts.filter((a) => this.accountUsable(a, now))
    if (usable.length === 0) return []
    const ready = usable.filter((a) => !(this.healthOf(a.id).cooldownUntil > now))
    if (ready.length === 0) return []
    if (this.config.strategy === 'fill-first') return ready
    const count = accounts.length
    const start = count > 0 ? ((this.runtime.cursor % count) + count) % count : 0
    const ordered = []
    for (let i = 0; i < count; i += 1) {
      const account = accounts[(start + i) % count]
      if (ready.includes(account)) ordered.push(account)
    }
    return ordered
  }

  nextReadyAt(now = Date.now()) {
    let earliest = 0
    for (const account of this.config.accounts) {
      if (!this.accountUsable(account, now)) continue
      const until = this.healthOf(account.id).cooldownUntil
      if (until > now && (earliest === 0 || until < earliest)) earliest = until
    }
    return earliest
  }

  addUsage(accountId, usage, modelId) {
    const account = this.usageOf(accountId)
    const input = num(usage?.inputTokens)
    const output = num(usage?.outputTokens)
    const cacheRead = num(usage?.cacheReadTokens)
    const cacheWrite = num(usage?.cacheWriteTokens)
    account.inputTokens += input
    account.outputTokens += output
    account.cacheReadTokens += cacheRead
    account.cacheWriteTokens += cacheWrite
    account.estimatedCredits = round6(account.estimatedCredits + costCredits(modelId, { inputTokens: input, outputTokens: output, cacheReadTokens: cacheRead, cacheWriteTokens: cacheWrite }))
  }

  noteSuccess(accountId, usage, modelId) {
    const now = Date.now()
    const health = this.healthOf(accountId)
    health.state = 'ok'
    health.cooldownUntil = 0
    health.authFailed = false
    health.lastError = ''
    health.lastSuccessAt = now
    health.lastUsedAt = now
    this.usageOf(accountId).requests += 1
    this.addUsage(accountId, usage, modelId)
    if (this.config.strategy !== 'fill-first') {
      const index = this.config.accounts.findIndex((a) => a.id === accountId)
      if (index >= 0) this.runtime.cursor = (index + 1) % Math.max(1, this.config.accounts.length)
    }
    this.persist()
  }

  noteFailure(accountId, failure) {
    const verdict = classifyFailure(failure)
    const now = Date.now()
    const health = this.healthOf(accountId)
    health.lastError = clampText(verdict.message, 400)
    health.lastFailureAt = now
    const quotaMs = this.config.quotaCooldownMinutes * 60000
    if (verdict.kind === 'auth') {
      health.authFailed = true
      health.state = 'auth'
      health.cooldownUntil = 0
    } else if (verdict.kind === 'quota') {
      health.state = 'quota'
      health.cooldownUntil = now + Math.max(verdict.retryAfterMs ?? 0, quotaMs)
    } else if (verdict.kind === 'rate') {
      health.state = 'rate'
      const rateWait = verdict.retryAfterMs && verdict.retryAfterMs > 0 ? Math.max(verdict.retryAfterMs, 5000) : 60000
      health.cooldownUntil = now + rateWait
    } else if (verdict.kind === 'transient') {
      health.state = 'transient'
      health.cooldownUntil = now + Math.max(verdict.retryAfterMs ?? 0, 15000)
    } else {
      health.state = 'error'
      health.cooldownUntil = 0
    }
    this.persist()
    return verdict
  }

  resetAccount(id) {
    const account = this.findAccount(id)
    const fresh = freshHealth()
    fresh.lastCheckAt = Date.now()
    this.runtime.health[id] = fresh
    this.persist()
    return { id: account.id }
  }

  resetUsage(id) {
    const account = this.findAccount(id)
    this.runtime.usage[id] = freshUsage()
    this.persist()
    return { id: account.id }
  }

  /* ------------------------------------------------------------- accounts */

  async addAccount(payload) {
    const apiKey = typeof payload.apiKey === 'string' ? payload.apiKey.trim() : ''
    if (apiKey === '') throw new Error('API key is required')
    if (/\s/.test(apiKey)) throw new Error('API key must not contain whitespace')
    if (this.config.accounts.some((a) => a.apiKey === apiKey)) throw new Error('This API key is already in the pool')
    let creditTopUp = 0
    if (payload.creditTopUp !== undefined && payload.creditTopUp !== null && payload.creditTopUp !== '') {
      const value = Number(payload.creditTopUp)
      if (!Number.isFinite(value) || value < 0) throw new Error('Top-up credits must be a non-negative number')
      creditTopUp = value
    }
    const account = normalizeConfigAccount({
      id: randomUUID(),
      name: cleanName(payload.name) || `Account ${this.config.accounts.length + 1}`,
      apiKey,
      creditTopUp,
      enabled: true,
    }, this.config.accounts.length)
    await this.applyConfigChange((config) => { config.accounts.push(account) })
    this.runtime.health[account.id] = freshHealth()
    this.runtime.usage[account.id] = freshUsage()
    return account
  }

  async updateAccount(id, patch) {
    const account = this.findAccount(id)
    const before = JSON.stringify(this.config)
    try {
      if (patch.name !== undefined) {
        const name = cleanName(patch.name)
        if (name !== '') account.name = name
      }
      if (patch.enabled !== undefined) account.enabled = patch.enabled !== false
      if (patch.creditTopUp !== undefined) {
        if (patch.creditTopUp === null || patch.creditTopUp === '') {
          account.creditTopUp = 0
        } else {
          const value = Number(patch.creditTopUp)
          if (!Number.isFinite(value) || value < 0) throw new Error('Top-up credits must be a non-negative number')
          account.creditTopUp = value
        }
      }
      let keyChanged = false
      if (typeof patch.apiKey === 'string' && patch.apiKey.trim() !== '') {
        const apiKey = patch.apiKey.trim()
        if (/\s/.test(apiKey)) throw new Error('API key must not contain whitespace')
        if (this.config.accounts.some((a) => a.id !== id && a.apiKey === apiKey)) throw new Error('This API key is already in the pool')
        account.apiKey = apiKey
        keyChanged = true
      }
      await this.commitConfig()
      if (keyChanged) {
        const health = this.healthOf(account.id)
        health.authFailed = false
        health.state = 'ok'
        health.lastError = ''
        health.cooldownUntil = 0
        this.persist()
      }
    } catch (error) {
      try { this.config = normalizeConfig(JSON.parse(before)) } catch { /* ignore */ }
      throw error
    }
    return { id: account.id }
  }

  async removeAccount(id) {
    const index = this.config.accounts.findIndex((a) => a.id === id)
    if (index < 0) throw new Error('Account not found')
    await this.applyConfigChange((config) => {
      config.accounts.splice(index, 1)
    })
    delete this.runtime.health[id]
    delete this.runtime.usage[id]
    const count = this.config.accounts.length
    this.runtime.cursor = count === 0 ? 0 : this.runtime.cursor % count
    this.persist()
    return { id }
  }

  async reorderAccounts(ids) {
    if (!Array.isArray(ids)) throw new Error('ids must be an array')
    const current = this.config.accounts.map((a) => a.id)
    const wanted = ids.map((id) => String(id))
    if (wanted.length !== current.length || new Set(wanted).size !== current.length || wanted.some((id) => !current.includes(id))) {
      throw new Error('ids must list every account id exactly once')
    }
    const byId = new Map(this.config.accounts.map((a) => [a.id, a]))
    await this.applyConfigChange((config) => {
      config.accounts = wanted.map((id) => byId.get(id))
    })
    return { ids: wanted }
  }

  async updateSettings(patch) {
    const next = { ...this.config }
    if (patch.strategy !== undefined) {
      if (patch.strategy !== 'round-robin' && patch.strategy !== 'fill-first') throw new Error('Unknown strategy')
      next.strategy = patch.strategy
    }
    if (patch.defaultEffort !== undefined) {
      if (patch.defaultEffort !== 'auto' && !EFFORT_SET.has(patch.defaultEffort)) throw new Error('Unknown reasoning effort')
      next.defaultEffort = patch.defaultEffort
    }
    if (patch.quotaCooldownMinutes !== undefined) {
      const minutes = Number(patch.quotaCooldownMinutes)
      if (!Number.isFinite(minutes) || minutes <= 0) throw new Error('Quota cooldown must be a positive number of minutes')
      next.quotaCooldownMinutes = Math.min(minutes, 1440)
    }
    if (patch.contextWindowK !== undefined) {
      const sizeK = Number(patch.contextWindowK)
      if (!Number.isFinite(sizeK) || sizeK <= 0) throw new Error('Context size must be a positive number of K tokens')
      next.contextWindowK = Math.min(sizeK, 4096)
    }
    await this.applyConfigChange((config) => {
      config.strategy = next.strategy
      config.defaultEffort = next.defaultEffort
      config.quotaCooldownMinutes = next.quotaCooldownMinutes
      config.contextWindowK = next.contextWindowK
    })
    return { strategy: this.config.strategy, defaultEffort: this.config.defaultEffort, quotaCooldownMinutes: this.config.quotaCooldownMinutes, contextWindowK: this.config.contextWindowK }
  }

  /* --------------------------------------------------------------- status */

  status() {
    const now = Date.now()
    return {
      ok: true,
      provider: PROVIDER_ID,
      providerName: PROVIDER_NAME,
      baseUrl: BASE_URL,
      settingsNs: this.settingsNs ?? null,
      settings: {
        strategy: this.config.strategy,
        defaultEffort: this.config.defaultEffort,
        quotaCooldownMinutes: this.config.quotaCooldownMinutes,
        contextWindowK: this.config.contextWindowK,
      },
      efforts: EFFORTS.map((id) => ({ id, name: EFFORT_LABELS[id] })),
      accounts: this.config.accounts.map((a) => {
        const health = this.healthOf(a.id)
        const usage = this.usageOf(a.id)
        const cooling = health.cooldownUntil > now
        const creditTopUp = a.creditTopUp > 0 ? a.creditTopUp : null
        const remaining = creditTopUp === null ? null : round6(creditTopUp - usage.estimatedCredits)
        return {
          id: a.id,
          name: a.name,
          keyHint: a.apiKey ? `${a.apiKey.slice(0, 8)}…${a.apiKey.slice(-4)}` : '',
          enabled: a.enabled,
          creditTopUp,
          usage: { ...usage, estimatedCredits: round6(usage.estimatedCredits) },
          remainingCredits: remaining,
          health: {
            ...health,
            cooling,
            cooldownRemainingMs: cooling ? health.cooldownUntil - now : 0,
          },
          createdAt: 0,
          lastUsedAt: health.lastUsedAt ?? 0,
        }
      }),
      models: this.effectiveModels().map((m) => {
        const meta = BUILTIN_BY_ID.get(m.id)
        const modelMax = num(m.contextWindow) || meta?.contextWindow || FALLBACK_CONTEXT_WINDOW
        const contextWindow = Math.min(modelMax, Math.max(1, num(this.config.contextWindowK) || 512) * 1024)
        const maxTokens = maxOutputTokensFor(m, meta, contextWindow)
        return { id: m.id, name: m.name, contextWindow, maxTokens }
      }),
      lastRefreshAt: this.runtime.lastRefreshAt,
      lastRefreshError: this.runtime.lastRefreshError,
      time: now,
    }
  }

  /* ----------------------------------------------------------- API calls */

  async fetchHostedModels(account, signal) {
    const started = Date.now()
    let response
    try {
      response = await fetch(`${BASE_URL}/models?type=hosted`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${account.apiKey}`, Accept: 'application/json' },
        signal,
      })
    } catch (error) {
      return { ok: false, status: 0, error: describeError(error), latencyMs: Date.now() - started }
    }
    const latencyMs = Date.now() - started
    const text = await safeText(response)
    if (!response.ok) {
      return { ok: false, status: response.status, error: describeApiError(response.status, text), latencyMs, retryAfterMs: retryAfterMsOf(response) }
    }
    let body
    try {
      body = JSON.parse(text)
    } catch {
      return { ok: false, status: response.status, error: 'Adaption returned a non-JSON /models response', latencyMs }
    }
    const models = []
    for (const item of Array.isArray(body?.data) ? body.data : []) {
      const id = typeof item?.id === 'string' ? item.id.trim() : ''
      if (id === '') continue
      const name = typeof item?.display_name === 'string' && item.display_name.trim() !== '' ? item.display_name.trim() : id
      const contextWindow = num(item?.max_input_tokens)
      const maxTokens = num(item?.max_output_tokens)
      models.push({
        id,
        name,
        ...(contextWindow > 0 ? { contextWindow } : {}),
        ...(maxTokens > 0 ? { maxTokens } : {}),
      })
    }
    return { ok: true, status: response.status, models, latencyMs }
  }

  applyProbeResult(account, result) {
    const health = this.healthOf(account.id)
    health.lastCheckAt = Date.now()
    health.lastLatencyMs = result.latencyMs ?? null
    if (result.ok) {
      if (health.authFailed) {
        health.authFailed = false
        if (health.state === 'auth') health.state = 'ok'
      }
      health.lastError = ''
      return
    }
    const verdict = classifyFailure({ message: result.error, status: result.status, providerRetryAfterMs: result.retryAfterMs })
    health.lastError = clampText(result.error, 400)
    if (verdict.kind === 'auth') {
      health.authFailed = true
      health.state = 'auth'
    } else if (verdict.kind === 'quota' && result.status && result.status * 1 === 402) {
      health.state = 'quota'
    }
  }

  async probeModel(account, modelId, signal) {
    const started = Date.now()
    let response
    let text = ''
    try {
      response = await fetch(`${BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${account.apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ model: modelId, messages: [{ role: 'user', content: 'ping' }], max_tokens: 8, stream: false }),
        signal,
      })
      text = await safeText(response)
    } catch (error) {
      const latencyMs = Date.now() - started
      const health = this.healthOf(account.id)
      health.lastCheckAt = Date.now()
      health.lastLatencyMs = latencyMs
      health.lastError = describeError(error)
      return { ok: false, status: 0, error: health.lastError, latencyMs }
    }
    const latencyMs = Date.now() - started
    if (!response.ok) {
      const error = describeApiError(response.status, text)
      this.applyProbeResult(account, { ok: false, status: response.status, error, latencyMs, retryAfterMs: retryAfterMsOf(response) })
      this.persist()
      return { ok: false, status: response.status, error, latencyMs }
    }
    let body
    try {
      body = JSON.parse(text)
    } catch {
      this.applyProbeResult(account, { ok: false, status: response.status, error: 'Adaption returned a non-JSON response', latencyMs })
      this.persist()
      return { ok: false, status: response.status, error: 'Adaption returned a non-JSON response', latencyMs }
    }
    const raw = body?.usage
    if (raw && typeof raw === 'object') {
      const prompt = num(raw.prompt_tokens)
      const cached = num(raw.prompt_tokens_details?.cached_tokens ?? raw.cache_read_input_tokens)
      const cacheWrite = num(raw.prompt_tokens_details?.cache_write_tokens)
      const completion = num(raw.completion_tokens)
      const uncached = Math.max(0, prompt - cached - cacheWrite)
      this.addUsage(account.id, { inputTokens: uncached, outputTokens: completion, cacheReadTokens: cached, cacheWriteTokens: cacheWrite }, modelId)
    }
    this.applyProbeResult(account, { ok: true, status: response.status, latencyMs })
    this.persist()
    const reply = typeof body?.choices?.[0]?.message?.content === 'string' ? body.choices[0].message.content : ''
    return { ok: true, status: response.status, latencyMs, model: modelId, reply: clampText(reply, 120) }
  }

  async probe(payload = {}) {
    const account = payload.accountId
      ? this.findAccount(payload.accountId)
      : this.orderedCandidates()[0]
        ?? this.config.accounts.find((a) => typeof a.apiKey === 'string' && a.apiKey !== '')
    if (!account) throw new Error('No account with an API key')
    if (typeof payload.model === 'string' && payload.model.trim() !== '') {
      return this.probeModel(account, payload.model.trim(), AbortSignal.timeout(30000))
    }
    const signal = AbortSignal.timeout(15000)
    const result = await this.fetchHostedModels(account, signal)
    this.applyProbeResult(account, result)
    this.persist()
    if (!result.ok) {
      return { ok: false, accountId: account.id, name: account.name, status: result.status, error: result.error, latencyMs: result.latencyMs }
    }
    return { ok: true, accountId: account.id, name: account.name, status: result.status, latencyMs: result.latencyMs, models: result.models.map((m) => m.id) }
  }

  async refreshModels(accountId) {
    const targets = this.config.accounts.filter((a) => a.enabled && a.apiKey && (!accountId || a.id === accountId))
    if (targets.length === 0) {
      const error = accountId ? 'Account not found or disabled' : 'No enabled account with an API key'
      this.runtime.lastRefreshError = error
      this.runtime.lastRefreshAt = Date.now()
      this.persist()
      return { ok: false, error, models: this.effectiveModels().length }
    }
    const found = new Map()
    const errors = []
    for (const account of targets) {
      const result = await this.fetchHostedModels(account, AbortSignal.timeout(15000))
      this.applyProbeResult(account, result)
      if (result.ok) {
        for (const item of result.models) {
          if (!found.has(item.id)) found.set(item.id, item)
        }
      } else {
        errors.push(`${account.name}: ${result.error}`)
      }
    }
    if (found.size > 0) {
      const ordered = []
      const seen = new Set()
      for (const builtin of BUILTIN_MODELS) {
        const hit = found.get(builtin.id)
        if (hit) {
          ordered.push({
            id: builtin.id,
            name: hit.name || builtin.name,
            contextWindow: num(hit.contextWindow) || builtin.contextWindow,
            maxTokens: num(hit.maxTokens) || builtin.contextWindow,
          })
          seen.add(builtin.id)
        }
      }
      for (const [id, item] of found) {
        if (!seen.has(id)) ordered.push({ ...item, id, name: item.name || id })
      }
      await this.applyConfigChange((config) => { config.models = ordered })
      this.runtime.lastRefreshAt = Date.now()
      this.runtime.lastRefreshError = clampText(errors.join('; '), 400)
      this.persist()
      try { this.onCatalogChanged?.() } catch (error) { this.warn(`dsh-adaption-connect: catalog change failed: ${error?.message ?? error}`) }
      return { ok: true, count: ordered.length, errors }
    }
    const error = errors.join('; ') || 'Adaption returned no models'
    this.runtime.lastRefreshAt = Date.now()
    this.runtime.lastRefreshError = clampText(error, 400)
    this.persist()
    return { ok: false, error: this.runtime.lastRefreshError, count: this.effectiveModels().length }
  }

  async addAndProbe(payload) {
    const account = await this.addAccount(payload)
    const check = await this.probe({ accountId: account.id })
    return { accountId: account.id, check }
  }

  /* ----------------------------------------------------------- descriptors */

  /** Model descriptor advertised to DSH (LlmResolvedModelInfo). */
  resolveModelInfo(modelId) {
    const entry = this.effectiveModels().find((m) => m.id === modelId)
    const meta = BUILTIN_BY_ID.get(modelId)
    if (!entry && !meta) return undefined
    const input = [...(meta?.input ?? ['text'])]
    const modelMax = num(entry?.contextWindow) || meta?.contextWindow || FALLBACK_CONTEXT_WINDOW
    const contextWindow = Math.min(modelMax, Math.max(1, num(this.config.contextWindowK) || 512) * 1024)
    const defaultMaxTokens = maxOutputTokensFor(entry, meta, contextWindow)
    const effortIds = effortsForModel(modelId)
    const efforts = effortIds.map((id) => ({ id, name: EFFORT_LABELS[id] }))
    const wanted = this.config.defaultEffort
    const defaultEffort = wanted !== 'auto' && effortIds.includes(wanted) ? wanted : undefined
    return {
      provider: PROVIDER_ID,
      id: modelId,
      name: entry?.name || meta?.name || modelId,
      inputModalities: input,
      context: { contextWindow },
      defaultMaxTokens,
      reasoning: {
        efforts,
        ...(defaultEffort ? { defaultEffort } : {}),
      },
    }
  }

  /** pi-ai model descriptors for the current model catalog. */
  piModels() {
    const list = this.effectiveModels()
    return list.map((entry) => {
      const meta = BUILTIN_BY_ID.get(entry.id)
      const input = meta?.input ?? ['text']
      const modelMax = num(entry.contextWindow) || meta?.contextWindow || FALLBACK_CONTEXT_WINDOW
      const contextWindow = Math.min(modelMax, Math.max(1, num(this.config.contextWindowK) || 512) * 1024)
      const maxTokens = maxOutputTokensFor(entry, meta, contextWindow)
      const thinkingLevelMap = {}
      for (const id of effortsForModel(entry.id)) {
        if (id !== 'off') thinkingLevelMap[id] = id
      }
      return {
        id: entry.id,
        name: entry.name || meta?.name || entry.id,
        api: 'openai-responses',
        provider: PROVIDER_ID,
        baseUrl: BASE_URL,
        input: [...input],
        cost: {
          input: meta?.price.input ?? 0,
          output: meta?.price.output ?? 0,
          cacheRead: meta?.price.cachedInput ?? 0,
          cacheWrite: meta?.price.cachedInput ?? 0,
        },
        contextWindow,
        maxTokens,
        reasoning: true,
        thinkingLevelMap,
        compat: { supportsReasoningEffort: true, supportsStore: false, supportsDeveloperRole: false },
      }
    })
  }
}

/* -------------------------------------------------------- pi-ai adapter glue */

function makePiProvider(pool) {
  const auth = {
    apiKey: {
      name: 'Adaption API key',
      async resolve({ credential }) {
        const key = credential?.key
        return typeof key === 'string' && key.length > 0 ? { auth: { apiKey: key }, source: 'Adaption account' } : undefined
      },
    },
  }
  const base = createProvider({
    id: PROVIDER_ID,
    name: PROVIDER_NAME,
    baseUrl: BASE_URL,
    auth,
    models: pool.piModels(),
    api: openAIResponsesApi(),
  })
  return { ...base, getModels: () => pool.piModels() }
}

function makeAttemptAdapter(pool, account) {
  const piProvider = makePiProvider(pool)
  const profile = {
    provider: PROVIDER_ID,
    displayName: PROVIDER_NAME,
    streamIdleTimeoutMs: 300000,
    retryPolicy: resolveRetryPolicy(undefined, 'dsh-adaption-connect retryPolicy'),
    configuredMaxTokens: new Map(),
    modelErrors: new Map(),
    ...IMAGE_BUDGETS,
    piProvider,
  }
  return new PiAiAdapter({
    profiles: () => new Map([[PROVIDER_ID, profile]]),
    auth: INERT_AUTH,
    resolveApiKey: async () => account.apiKey,
    resolveAttachments: () => pool.getAttachments?.(),
  })
}

class AdaptionAdapter extends LlmAdapter {
  constructor(pool) {
    super()
    this.pool = pool
  }

  providerInfo(provider) {
    return { id: provider, name: PROVIDER_NAME }
  }

  providerRetryPolicy() {
    return undefined
  }

  async listModels(provider) {
    if (provider !== PROVIDER_ID) return []
    return this.pool.effectiveModels().map((m) => ({ provider: PROVIDER_ID, id: m.id, name: m.name }))
  }

  async resolveModel(provider, model) {
    if (provider !== PROVIDER_ID) {
      throw new LlmError(`adaption adapter does not own provider "${provider}"`, 'NO_ADAPTER')
    }
    const info = this.pool.resolveModelInfo(model)
    if (!info) throw new LlmError(`model "${model}" is not available from Adaption`, 'UNKNOWN_MODEL')
    return info
  }

  async *stream(options) {
    if (options.provider !== PROVIDER_ID) {
      throw new LlmError(`adaption adapter does not own provider "${options.provider}"`, 'NO_ADAPTER')
    }
    const model = options.model
    const info = this.pool.resolveModelInfo(model)
    if (!info) {
      yield finishError({ code: 'UNKNOWN_MODEL', message: `Adaption model "${model}" is not available` })
      return
    }

    const MAX_WAIT_MS = 90000
    const signal = options.signal
    let waitedMs = 0
    let lastFailure

    while (true) {
      const candidates = this.pool.orderedCandidates()
      if (candidates.length === 0) {
        const anyUsable = this.pool.config.accounts.some((a) => this.pool.accountUsable(a, Date.now()))
        if (!anyUsable) {
          const reason = this.pool.config.accounts.some((a) => a.enabled && a.apiKey)
            ? 'all enabled Adaption accounts are invalid or disabled'
            : 'no enabled Adaption account with an API key is configured'
          yield finishError({ code: 'AUTH', message: `Adaption: ${reason}. Add, enable, or reset an account in Settings → Adaption.` })
          return
        }
        const nextAt = this.pool.nextReadyAt()
        const delay = nextAt > 0 ? nextAt - Date.now() : 0
        if (delay > 0 && waitedMs + delay <= MAX_WAIT_MS) {
          const completed = await sleepAbortable(delay, signal)
          waitedMs += delay
          if (!completed) { yield finishAborted(); return }
          continue
        }
        yield finishError(lastFailure ?? {
          code: 'RATE_LIMIT',
          message: delay > 0
            ? `Adaption: all usable accounts are cooling down for about ${Math.ceil(delay / 1000)}s (rate limit / quota). Try again shortly.`
            : 'Adaption: no usable account is ready right now.',
        })
        return
      }

      for (const account of candidates) {
        const attempt = makeAttemptAdapter(this.pool, account)
        const attemptUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }
        let emitted = false
        let failed = false
        let failure
        let aborted = false
        try {
          const iterator = attempt.stream(options)[Symbol.asyncIterator]()
          while (true) {
            const step = await iterator.next()
            if (step.done) break
            const chunk = step.value
            if (!chunk) continue
            if (chunk.type === 'usage') {
              const usage = chunk.usage
              attemptUsage.inputTokens += num(usage?.inputTokens)
              attemptUsage.outputTokens += num(usage?.outputTokens)
              attemptUsage.cacheReadTokens += num(usage?.cacheReadTokens)
              attemptUsage.cacheWriteTokens += num(usage?.cacheWriteTokens)
              continue
            }
            if (chunk.type === 'finish') {
              const kind = chunk.reason?.kind
              if (kind === 'error') {
                failed = true
                failure = chunk.reason.failure ?? { code: 'SERVER', message: 'Adaption request failed' }
                break
              }
              if (kind === 'aborted') {
                aborted = true
                yield chunk
                return
              }
              // Success.
              this.pool.noteSuccess(account.id, attemptUsage, model)
              if (attemptUsage.inputTokens > 0 || attemptUsage.outputTokens > 0 || attemptUsage.cacheReadTokens > 0 || attemptUsage.cacheWriteTokens > 0) {
                yield { type: 'usage', usage: attemptUsage }
              }
              yield chunk
              return
            }
            emitted = true
            yield chunk
          }
        } catch (error) {
          failed = true
          failure = failureFromError(error)
        }

        if (!failed) {
          if (!aborted) {
            // The attempt ended without a finish chunk: treat as a broken stream.
            failure = { code: 'STREAM_CLOSED', message: 'Adaption stream ended without a finish event' }
          } else {
            return
          }
        }

        this.pool.addUsage(account.id, attemptUsage, model)
        const verdict = this.pool.noteFailure(account.id, failure)
        lastFailure = failure
        if (emitted || !verdict.retryable) {
          yield { type: 'usage', usage: attemptUsage }
          yield finishError(failure)
          return
        }
        // Retryable failure before any content was streamed: try the next account.
      }

      // Every candidate failed retryably. If the failure looks short-lived and
      // the earliest account is back soon, wait (bounded) and retry once.
      const verdict = lastFailure ? classifyFailure(lastFailure) : null
      const nextAt = this.pool.nextReadyAt()
      const delay = nextAt > Date.now() ? nextAt - Date.now() : 0
      const waitable = verdict && (verdict.kind === 'rate' || verdict.kind === 'transient')
      if (waitable && delay > 0 && waitedMs + delay <= MAX_WAIT_MS) {
        const completed = await sleepAbortable(delay, signal)
        waitedMs += delay
        if (!completed) { yield finishAborted(); return }
        continue
      }
      yield finishError(lastFailure ?? { code: 'SERVER', message: 'Adaption: all accounts failed' })
      return
    }
  }
}

/* ------------------------------------------------------------------ routes */

function sendJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  })
  res.end(payload)
}

const BODY_LIMIT = 256 * 1024

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > BODY_LIMIT) {
        reject(new Error('Request body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        resolve(text === '' ? {} : JSON.parse(text))
      } catch {
        reject(new Error('Invalid JSON body'))
      }
    })
    req.on('error', (error) => reject(error))
  })
}

function makeStatusHandler(pool, credentialConfigured) {
  return async (req, res) => {
    if (req.method !== 'GET') {
      sendJson(res, 405, { ok: false, error: 'Method not allowed' })
      return
    }
    try {
      const body = pool.status()
      let configured = false
      try { configured = await credentialConfigured() } catch { configured = false }
      body.dshCredential = { ref: CREDENTIAL_REF, configured }
      sendJson(res, 200, body)
    } catch (error) {
      sendJson(res, 500, { ok: false, error: error?.message ?? String(error) })
    }
  }
}

function makeActionHandler(pool, importFromDshCredential) {
  return async (req, res) => {
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'Method not allowed' })
      return
    }
    let payload
    try {
      payload = await readJsonBody(req)
    } catch (error) {
      sendJson(res, 400, { ok: false, error: error?.message ?? 'Invalid request body' })
      return
    }
    const action = typeof payload?.action === 'string' ? payload.action : ''
    try {
      let result
      switch (action) {
        case 'add':
          result = await pool.addAndProbe(payload)
          break
        case 'remove':
          result = await pool.removeAccount(payload.id)
          break
        case 'update':
          result = await pool.updateAccount(payload.id, payload)
          break
        case 'reorder':
          result = await pool.reorderAccounts(payload.ids)
          break
        case 'reset':
          result = pool.resetAccount(payload.id)
          break
        case 'resetUsage':
          result = pool.resetUsage(payload.id)
          break
        case 'settings':
          result = await pool.updateSettings(payload)
          break
        case 'refresh':
          result = await pool.refreshModels(payload.accountId)
          break
        case 'probe':
          result = await pool.probe(payload)
          break
        case 'importCredential':
          result = await importFromDshCredential()
          break
        default:
          sendJson(res, 400, { ok: false, error: `Unknown action "${action}"` })
          return
      }
      sendJson(res, 200, { ok: true, result, status: pool.status() })
    } catch (error) {
      sendJson(res, 200, { ok: false, error: error?.message ?? String(error), status: pool.status() })
    }
  }
}

/* ------------------------------------------------------------------- apply */

function settingsNamespaceOf(ctx) {
  const id = ctx?.fiber?.entry?.options?.id
  return typeof id === 'string' && id !== '' ? id : DEFAULT_SETTINGS_NS
}

export function apply(ctx, config) {
  const settingsNs = settingsNamespaceOf(ctx)
  const getSettings = () => {
    try { return ctx.get?.('settings') } catch { return undefined }
  }
  const readSettingsRow = () => {
    try {
      const service = getSettings()
      const rows = service && typeof service.describe === 'function' ? service.describe() : []
      if (!Array.isArray(rows)) return undefined
      const own = rows.find((r) => r && r.ns === settingsNs) ?? rows.find((r) => r && String(r.ns) === name)
      if (own) return { value: own.value, legacy: false }
      const legacy = rows.find((r) => r && r.ns === LEGACY_SETTINGS_NS)
      return legacy ? { value: legacy.value, legacy: true } : undefined
    } catch {
      return undefined
    }
  }
  const writeSettingsConfig = async (next) => {
    const service = getSettings()
    if (!service || typeof service.mutate !== 'function') {
      throw new Error('DSH 设置服务不可用，无法保存 Adaption 设置')
    }
    const ops = [
      { op: 'set', path: ['accounts'], value: next.accounts },
      { op: 'set', path: ['strategy'], value: next.strategy },
      { op: 'set', path: ['defaultEffort'], value: next.defaultEffort },
      { op: 'set', path: ['quotaCooldownMinutes'], value: next.quotaCooldownMinutes },
      { op: 'set', path: ['contextWindowK'], value: next.contextWindowK },
      { op: 'set', path: ['models'], value: next.models },
    ]
    await service.mutate(settingsNs, ops, undefined)
  }

  const settingsRow = readSettingsRow()
  const initialConfig = settingsRow?.value ?? unwrapValue(config) ?? {}
  const pool = new AdaptionPool({
    logger: ctx.logger,
    settingsNs,
    initialConfig,
    writeConfig: writeSettingsConfig,
    getAttachments: () => {
      try { return ctx.get?.('attachments') } catch { return undefined }
    },
  })
  // Configuration read from the pre-rename namespace: re-commit it under the new namespace.
  if (settingsRow?.legacy && pool.config.accounts.length > 0) pool.pendingConfigWrite = true
  if (pool.pendingConfigWrite) {
    pool.commitConfig()
      .then(() => { pool.pendingConfigWrite = false; pool.persist() })
      .catch((error) => pool.warn(`dsh-adaption-connect: could not migrate legacy pool settings into DSH settings: ${error?.message ?? error}`))
  }

  const adapter = new AdaptionAdapter(pool)
  let handle
  pool.onCatalogChanged = () => {
    try { handle?.replace?.([PROVIDER_ID]) } catch (error) { pool.warn(`dsh-adaption-connect: catalog refresh emit failed: ${error?.message ?? error}`) }
  }
  handle = ctx.llm.registerAdapter([PROVIDER_ID], adapter)
  ctx.effect(() => () => {
    try { handle?.() } catch { /* already disposed */ }
  })

  // Show this provider in DSH's 设置 → 模型 page (same mechanism as WorkBuddy).
  try {
    ctx.llm.registerConfigurableProviders([{
      provider: PROVIDER_ID,
      displayName: PROVIDER_NAME,
      settingsNs,
      settingsPath: [],
      declared: false,
    }])
  } catch (error) {
    pool.warn(`dsh-adaption-connect: registerConfigurableProviders failed: ${error?.message ?? error}`)
  }
  try {
    if (typeof ctx.llm.registerModelDiscovery === 'function') {
      ctx.llm.registerModelDiscovery(settingsNs, async (request) => {
        if (request && request.provider && request.provider !== PROVIDER_ID) return []
        return pool.effectiveModels().map((m) => {
          const meta = BUILTIN_BY_ID.get(m.id)
          const contextWindow = meta?.contextWindow ?? 131072
          return {
            id: m.id,
            name: m.name || meta?.name || m.id,
            contextWindow,
            maxTokens: contextWindow,
            inputModalities: [...(meta?.input ?? ['text'])],
          }
        })
      })
    }
  } catch (error) {
    pool.warn(`dsh-adaption-connect: registerModelDiscovery failed: ${error?.message ?? error}`)
  }

  const dshCredentials = () => {
    try { return ctx.get?.('credentials') } catch { return undefined }
  }
  const credentialConfigured = async () => {
    const services = dshCredentials()
    if (!services) return false
    const hit = await services.resolve(CREDENTIAL_REF)
    return typeof hit?.value === 'string' && hit.value.trim().length > 0
  }
  const importFromDshCredential = async () => {
    const services = dshCredentials()
    if (!services) throw new Error(`此 DSH 未挂载凭据服务，无法读取 ${CREDENTIAL_REF}`)
    const hit = await services.resolve(CREDENTIAL_REF)
    const apiKey = typeof hit?.value === 'string' ? hit.value.trim() : ''
    if (apiKey === '') throw new Error(`DSH 凭据中没有 ${CREDENTIAL_REF}，请先在“模型”设置里填写，或直接在本页添加 Key`)
    const existing = pool.config.accounts.find((account) => account.apiKey === apiKey)
    if (existing) return { ok: true, accountId: existing.id, name: existing.name, imported: false }
    const account = await pool.addAccount({ name: 'DSH 凭据导入', apiKey })
    let probe
    try { probe = await pool.probe({ accountId: account.id }) } catch { /* probe is advisory */ }
    return { ok: true, accountId: account.id, name: account.name, imported: true, probe }
  }

  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({ kind: 'exact', path: ROUTE_STATUS, handler: makeStatusHandler(pool, credentialConfigured) }))
    webCtx.effect(() => webCtx.webServer.register({ kind: 'exact', path: ROUTE_ACTION, handler: makeActionHandler(pool, importFromDshCredential) }))
  })
  try {
    ctx.logger?.info?.(`dsh-adaption-connect: provider "${PROVIDER_ID}" registered under settings namespace "${settingsNs}" (${pool.config.accounts.length} account(s), ${pool.effectiveModels().length} model(s))`)
  } catch { /* ignore */ }
}
