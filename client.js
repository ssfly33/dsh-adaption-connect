/*
 * dsh-adaption-connect — browser half (settings page).
 *
 * Registers one `settings.section` entry ("Adaption") that manages the host
 * pool through /plugins/dsh-adaption-connect/status and .../action.
 */
window.__ModuleLoader__.load({
  id: 'dsh-adaption-connect',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
    const React = require('react')
    const h = React.createElement

    const ROUTE_STATUS = '/plugins/dsh-adaption-connect/status'
    const ROUTE_ACTION = '/plugins/dsh-adaption-connect/action'
    const EMPTY = []

    /* ---------------------------------------------------------------- i18n */

    const MESSAGES = {
      zh: {
        'nav.panel': 'Adaption',
        'title': 'Adaption 账号池',
        'subtitle': '把多个 Adaption API Key 组成一个统一的模型提供方：额度用尽、限流或 Key 失效时自动换到下一个账号。',
        'reload': '刷新',
        'loading': '加载中…',
        'error.load': '无法读取账号池状态：',
        'error.action': '操作失败：',
        'banner.usage': '提示：Adaption 没有提供余额查询接口。页面上显示的“消耗估算 / 剩余估算”是按 Adaption 公布的每百万 token 价格与本地 token 统计计算出来的，仅供参考，不是官方余额。',
        'banner.storage': '账号、策略和模型列表保存在 DSH 的设置中（API Key 以 secret 角色保存）；用量与健康状态保存在本机 ~/.dsh/adaption-connect/state.json。',
        'accounts.title': '账号',
        'accounts.empty': '还没有账号。在下面填写一个 Adaption API Key 即可开始使用。',
        'accounts.importHint': 'DSH 凭据里已保存 ADAPTIONLABS_API_KEY：',
        'accounts.import': '从 DSH 凭据导入',
        'accounts.importing': '导入中…',
        'accounts.importDone': '已从 DSH 凭据导入账号',
        'accounts.importExisting': '该 DSH 凭据已在账号池中',
        'accounts.hint': '拖动账号左侧的把手调整使用顺序。默认“顺序”策略会一直使用最上面的可用账号，直到额度用尽或出错才换下一个。',
        'add.title': '添加账号',
        'form.name': '名称（可选）',
        'form.key': 'API Key（pt_live_…）',
        'form.keyRequired': '请填写 API Key',
        'form.topUp': '充值 credits（可选）',
        'form.add': '添加并检测',
        'form.adding': '添加中…',
        'account.test': '测试',
        'account.testing': '检测中…',
        'account.reset': '重置状态',
        'account.resetUsage': '清零用量',
        'account.enable': '启用',
        'account.disable': '停用',
        'account.remove': '删除',
        'account.removeConfirm': '确认删除',
        'account.edit': '编辑',
        'account.editSave': '保存',
        'account.saving': '保存中…',
        'account.editCancel': '取消',
        'account.editName': '名称',
        'account.editKey': '新的 API Key（留空则不变）',
        'account.editTopUp': '充值 credits（留空或 0 表示不设置）',
        'account.editEmpty': '名称、Key 都没改',
        'account.drag': '拖动调整顺序',
        'account.requests': '请求',
        'account.tokens': 'tokens',
        'account.used': '累计估算',
        'account.topUp': '充值额度',
        'account.remaining': '剩余估算',
        'account.lastError': '最近错误',
        'account.checked': '最近检测',
        'account.never': '从未',
        'status.ok': '可用',
        'status.disabled': '已停用',
        'status.auth': 'Key 无效',
        'status.quota': '额度用尽',
        'status.rate': '限流中',
        'status.transient': '暂时不可用',
        'status.error': '出错',
        'status.cooling': '冷却',
        'unit.min': '分钟',
        'unit.sec': '秒',
        'settings.title': '策略',
        'settings.strategy': '选号策略',
        'settings.strategy.round-robin': '轮询：每个成功请求后切换下一个账号',
        'settings.strategy.fill-first': '顺序（默认）：先用第一个，用尽或失败后换下一个',
        'settings.defaultEffort': '默认思考深度',
        'settings.effort.auto': '自动（不指定，由 Adaption 决定）',
        'settings.quotaCooldown': '额度用尽后的冷却时间（分钟）',
        'settings.save': '保存冷却时间',
        'settings.contextWindow': '上下文大小（K tokens，默认 512，按模型上限自动封顶）',
        'settings.saveContext': '保存上下文',
        'settings.saved': '已保存',
        'models.title': '模型列表',
        'models.refresh': '刷新模型列表',
        'models.refreshing': '刷新中…',
        'models.hint': '从已启用账号的 Adaption /models?type=hosted 拉取；刷新后会通知 DSH 更新模型选择器。',
        'models.empty': '还没有模型，点击“刷新模型列表”获取。',
        'models.lastRefresh': '上次刷新',
        'models.error': '刷新失败：',
        'models.count': '个模型',
        'models.context': '上下文',
        'probe.title': '可用性检测',
        'probe.hint': '“测试”会向该账号请求模型列表；检测模型会发一条最小对话请求（最多 8 tokens，会消耗少量 credits）。',
        'probe.model': '模型',
        'probe.run': '检测模型',
        'probe.resultOk': '可用',
        'probe.resultFail': '不可用',
        'probe.modelsFound': '找到模型数',
        'probe.latency': '耗时',
        'accounts.bulk': '批量导入（每行一个 Key）',
        'accounts.bulkPlaceholder': '每行一个 API Key（pt_live_…）；空白行和重复 Key 会被忽略',
        'accounts.bulkAdd': '批量导入',
        'accounts.bulkImporting': '导入中…',
        'accounts.bulkDone': '已导入 {n} 个账号',
        'accounts.bulkSkipped': '跳过 {n} 个（空白或重复）',
        'accounts.showKeys': '显示完整 Key',
        'accounts.hideKeys': '隐藏完整 Key',
        'probe.batch': '批量检测全部账号',
        'probe.batchRunning': '后台检测中（{d}/{t}）…',
        'probe.batchModels': '批量检测全部模型',
        'probe.batchModelHint': '模型批量检测用第一个可用账号逐个发最小对话请求',
        'probe.batchDone': '上次批量检测完成，共 {n} 个目标',
        'settings.strategy.least-used': '负载均衡：优先选最近请求最少、消耗最少的账号',
      },
      en: {
        'nav.panel': 'Adaption',
        'title': 'Adaption Pool',
        'subtitle': 'Pool several Adaption API keys behind one provider: requests automatically move to the next account when quota runs out, the key is rate limited, or it stops working.',
        'reload': 'Refresh',
        'loading': 'Loading…',
        'error.load': 'Could not load the pool status: ',
        'error.action': 'Request failed: ',
        'banner.usage': 'Note: Adaption has no balance endpoint. The "estimated usage / remaining" numbers below are local estimates computed from published per-million-token credits prices and observed token counts — not an official balance.',
        'banner.storage': 'Accounts, strategy and the model list live in DSH settings (API keys use the secret role); usage and health state are stored at ~/.dsh/adaption-connect/state.json.',
        'accounts.title': 'Accounts',
        'accounts.empty': 'No accounts yet. Add an Adaption API key below to get started.',
        'accounts.importHint': 'DSH credentials already hold ADAPTIONLABS_API_KEY: ',
        'accounts.import': 'Import from DSH credentials',
        'accounts.importing': 'Importing…',
        'accounts.importDone': 'Imported the account from DSH credentials',
        'accounts.importExisting': 'That DSH credential is already in the pool',
        'accounts.hint': 'Drag the handle at the left of an account to change its order. The default "fill-first" strategy keeps using the first usable account until it fails or runs out.',
        'add.title': 'Add account',
        'form.name': 'Name (optional)',
        'form.key': 'API key (pt_live_…)',
        'form.keyRequired': 'Enter an API key',
        'form.topUp': 'Top-up credits (optional)',
        'form.add': 'Add & check',
        'form.adding': 'Adding…',
        'account.test': 'Test',
        'account.testing': 'Testing…',
        'account.reset': 'Reset state',
        'account.resetUsage': 'Reset usage',
        'account.enable': 'Enable',
        'account.disable': 'Disable',
        'account.remove': 'Remove',
        'account.removeConfirm': 'Confirm remove',
        'account.edit': 'Edit',
        'account.editSave': 'Save',
        'account.saving': 'Saving…',
        'account.editCancel': 'Cancel',
        'account.editName': 'Name',
        'account.editKey': 'New API key (leave empty to keep)',
        'account.editTopUp': 'Top-up credits (empty or 0 to unset)',
        'account.editEmpty': 'Nothing to change',
        'account.drag': 'Drag to reorder',
        'account.requests': 'requests',
        'account.tokens': 'tokens',
        'account.used': 'estimated used',
        'account.topUp': 'top-up',
        'account.remaining': 'estimated left',
        'account.lastError': 'Last error',
        'account.checked': 'Last check',
        'account.never': 'never',
        'status.ok': 'Available',
        'status.disabled': 'Disabled',
        'status.auth': 'Invalid key',
        'status.quota': 'Quota exhausted',
        'status.rate': 'Rate limited',
        'status.transient': 'Temporarily down',
        'status.error': 'Error',
        'status.cooling': 'cooling',
        'unit.min': 'min',
        'unit.sec': 'sec',
        'settings.title': 'Strategy',
        'settings.strategy': 'Account selection',
        'settings.strategy.round-robin': 'Round-robin: advance to the next account after each successful request',
        'settings.strategy.fill-first': 'Fill-first (default): use the first account until it fails or runs out',
        'settings.defaultEffort': 'Default reasoning depth',
        'settings.effort.auto': 'Auto (omit; let Adaption decide)',
        'settings.quotaCooldown': 'Cooldown after quota exhaustion (minutes)',
        'settings.save': 'Save cooldown',
        'settings.contextWindow': 'Context size (K tokens, default 512; capped per model)',
        'settings.saveContext': 'Save context',
        'settings.saved': 'Saved',
        'models.title': 'Model list',
        'models.refresh': 'Refresh models',
        'models.refreshing': 'Refreshing…',
        'models.hint': 'Fetched from Adaption /models?type=hosted using enabled accounts; refreshing notifies DSH so its model picker updates.',
        'models.empty': 'No models yet. Click "Refresh models".',
        'models.lastRefresh': 'Last refresh',
        'models.error': 'Refresh failed: ',
        'models.count': 'models',
        'models.context': 'context',
        'probe.title': 'Availability checks',
        'probe.hint': '"Test" requests the model list from that account; testing a model sends a minimal chat request (at most 8 tokens; costs a tiny amount of credits).',
        'probe.model': 'Model',
        'probe.run': 'Test model',
        'probe.resultOk': 'Available',
        'probe.resultFail': 'Unavailable',
        'probe.modelsFound': 'models found',
        'probe.latency': 'latency',
        'accounts.bulk': 'Bulk import (one key per line)',
        'accounts.bulkPlaceholder': 'One API key per line (pt_live_…); blank lines and duplicates are ignored',
        'accounts.bulkAdd': 'Import',
        'accounts.bulkImporting': 'Importing…',
        'accounts.bulkDone': 'Imported {n} accounts',
        'accounts.bulkSkipped': 'Skipped {n} (blank or duplicate)',
        'accounts.showKeys': 'Show full keys',
        'accounts.hideKeys': 'Hide full keys',
        'probe.batch': 'Probe all accounts',
        'probe.batchRunning': 'Probing in background ({d}/{t})…',
        'probe.batchModels': 'Probe all models',
        'probe.batchModelHint': 'Model batch probe sends a minimal chat request per model from the first usable account',
        'probe.batchDone': 'Last batch probe finished: {n} targets',
        'settings.strategy.least-used': 'Least-used: prefer the account with the fewest recent requests and lowest spend',
      },
    }

    function fallbackT(key) { return key }

    function fillVars(text, vars) {
      return String(text || '').replace(/\{(\w+)\}/gu, (m, k) => (vars && vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m))
    }

    /* ------------------------------------------------------------- styles */

    const STYLE_ID = 'dsap-styles'
    const CSS = `
.dsap-page{display:flex;flex-direction:column;gap:14px;padding:2px 0 28px;color:var(--dsw-alias-label-primary,#e8e8ea);font-size:13px}
.dsap-header{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
.dsap-title{font-size:16px;font-weight:600}
.dsap-sub{font-size:12px;line-height:1.55;color:var(--dsw-alias-label-tertiary,#8b8d94);margin-top:4px}
.dsap-card{border:1px solid var(--dsw-alias-border-l2,#36373b);background:var(--dsw-alias-bg-layer-3,#1f2024);border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:10px;min-width:0}
.dsap-card-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.dsap-card-title{font-size:14px;font-weight:600}
.dsap-hint{font-size:12px;line-height:1.55;color:var(--dsw-alias-label-tertiary,#8b8d94)}
.dsap-notice{font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary,#b4b6bd);border:1px dashed var(--dsw-alias-border-l2,#36373b);border-radius:8px;padding:8px 10px;background:var(--dsw-alias-bg-layer-1,#17181b)}
.dsap-error{font-size:12px;line-height:1.5;color:var(--dsw-alias-state-error-primary,#ef4444);word-break:break-word}
.dsap-ok{font-size:12px;line-height:1.5;color:var(--dsw-alias-state-success-primary,#22c55e);word-break:break-word}
.dsap-btn{border:1px solid var(--dsw-alias-border-l2,#36373b);background:var(--dsw-alias-bg-layer-2,#2a2b30);color:var(--dsw-alias-label-primary,#e8e8ea);border-radius:8px;padding:6px 11px;font-size:12px;line-height:1.25;cursor:pointer;white-space:nowrap}
.dsap-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,#33353c)}
.dsap-btn:disabled{opacity:.5;cursor:not-allowed}
.dsap-btn--primary{background:var(--dsw-alias-brand-primary,#2563eb);border-color:transparent;color:#fff}
.dsap-btn--danger{color:var(--dsw-alias-state-error-primary,#ef4444)}
.dsap-btn--small{padding:4px 8px;font-size:11px}
.dsap-input,.dsap-select{border:1px solid var(--dsw-alias-border-l2,#36373b);background:var(--dsw-alias-bg-layer-1,#17181b);color:var(--dsw-alias-label-primary,#e8e8ea);border-radius:8px;padding:7px 9px;font-size:12px;min-width:0;box-sizing:border-box}
.dsap-input::placeholder{color:var(--dsw-alias-label-dimmed,#6b6e76)}
.dsap-input:focus,.dsap-select:focus{outline:1px solid var(--dsw-alias-brand-primary,#2563eb)}
.dsap-form{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.dsap-form .dsap-input{flex:1 1 150px}
.dsap-account{border:1px solid var(--dsw-alias-border-l2,#36373b);background:var(--dsw-alias-bg-layer-2,#232428);border-radius:10px;padding:11px 12px;display:flex;flex-direction:column;gap:7px;min-width:0}
.dsap-account-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dsap-name{font-size:13px;font-weight:600}
.dsap-key{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8d94)}
.dsap-badge{display:inline-flex;align-items:center;border-radius:999px;padding:1px 8px;font-size:11px;line-height:1.6;border:1px solid var(--dsw-alias-border-l2,#36373b)}
.dsap-badge--ok{color:var(--dsw-alias-state-success-primary,#22c55e);border-color:var(--dsw-alias-state-success-primary,#22c55e)}
.dsap-badge--warn{color:var(--dsw-alias-state-warn-primary,#f59e0b);border-color:var(--dsw-alias-state-warn-primary,#f59e0b)}
.dsap-badge--err{color:var(--dsw-alias-state-error-primary,#ef4444);border-color:var(--dsw-alias-state-error-primary,#ef4444)}
.dsap-meta{font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary,#b4b6bd);word-break:break-word}
.dsap-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dsap-empty{font-size:12px;color:var(--dsw-alias-label-tertiary,#8b8d94)}
.dsap-models{display:flex;flex-wrap:wrap;gap:6px}
.dsap-chip{border:1px solid var(--dsw-alias-border-l2,#36373b);border-radius:999px;padding:2px 9px;font-size:11px;line-height:1.7;background:var(--dsw-alias-bg-layer-2,#232428);color:var(--dsw-alias-label-secondary,#b4b6bd)}
.dsap-handle{cursor:grab;user-select:none;color:var(--dsw-alias-label-tertiary,#8b8d94);padding:0 3px;font-size:14px;line-height:1;letter-spacing:-1px}
.dsap-handle:active{cursor:grabbing}
.dsap-account--over{outline:1px dashed var(--dsw-alias-brand-primary,#2563eb);outline-offset:1px}
.dsap-account--edit{border-color:var(--dsw-alias-brand-primary,#2563eb)}
.dsap-editform{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding-top:8px;border-top:1px dashed var(--dsw-alias-border-l2,#36373b)}
.dsap-editform .dsap-input{flex:1 1 160px}
.dsap-result{font-size:12px;line-height:1.5;word-break:break-word}
.dsap-card .t{color:var(--dsw-alias-label-tertiary,#8b8d94)}
`

    function ensureStyles() {
      try {
        if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return
        const style = document.createElement('style')
        style.id = STYLE_ID
        style.textContent = CSS
        document.head.appendChild(style)
      } catch { /* styling is best-effort */ }
    }

    /* ------------------------------------------------------------- network */

    function routeUrl(path) {
      const base = typeof document !== 'undefined' && document.baseURI ? document.baseURI : 'http://localhost/'
      const url = new URL(path.replace(/^\/+/u, ''), base)
      return url.pathname + url.search
    }

    async function requestJson(path, init) {
      const response = await fetch(routeUrl(path), Object.assign({ credentials: 'same-origin' }, init))
      let body = null
      try { body = await response.json() } catch { body = null }
      if (!response.ok) {
        const message = body && typeof body.error === 'string' && body.error ? body.error : ('HTTP ' + response.status)
        throw new Error(message)
      }
      return body
    }

    function loadStatus() {
      return requestJson(ROUTE_STATUS, { method: 'GET' })
    }

    function postAction(payload) {
      return requestJson(ROUTE_ACTION, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    }

    /* ------------------------------------------------------------ helpers */

    function formatCredits(value) {
      const v = typeof value === 'number' && Number.isFinite(value) ? value : 0
      if (v === 0) return '0'
      if (Math.abs(v) >= 100) return v.toFixed(1)
      if (Math.abs(v) >= 1) return v.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
      return v.toFixed(5).replace(/0+$/, '').replace(/\.$/, '')
    }

    function formatTokens(value) {
      const v = typeof value === 'number' && Number.isFinite(value) ? value : 0
      if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M'
      if (v >= 1e3) return (v / 1e3).toFixed(1) + 'k'
      return String(v)
    }

    function formatTime(ts) {
      if (!ts) return ''
      try { return new Date(ts).toLocaleString() } catch { return '' }
    }

    function badgeClassOf(account) {
      if (!account.enabled) return 'dsap-badge dsap-badge--warn'
      const health = account.health || {}
      if (health.authFailed || health.state === 'auth' || health.state === 'error') return 'dsap-badge dsap-badge--err'
      if (health.cooling) return health.state === 'quota' ? 'dsap-badge dsap-badge--err' : 'dsap-badge dsap-badge--warn'
      if (health.state === 'quota') return 'dsap-badge dsap-badge--warn'
      return 'dsap-badge dsap-badge--ok'
    }

    function statusTextOf(account, t) {
      if (!account.enabled) return t('status.disabled')
      const health = account.health || {}
      if (health.authFailed || health.state === 'auth') return t('status.auth')
      if (health.cooling) {
        const ms = typeof health.cooldownRemainingMs === 'number' ? health.cooldownRemainingMs : 0
        if (health.state === 'quota') return t('status.quota') + ' · ' + t('status.cooling') + ' ' + Math.max(1, Math.ceil(ms / 60000)) + ' ' + t('unit.min')
        if (health.state === 'rate') return t('status.rate') + ' · ' + Math.max(1, Math.ceil(ms / 1000)) + ' ' + t('unit.sec')
        return t('status.cooling') + ' · ' + Math.max(1, Math.ceil(ms / 1000)) + ' ' + t('unit.sec')
      }
      if (health.state === 'quota') return t('status.quota')
      if (health.state === 'transient') return t('status.transient')
      if (health.state === 'error') return t('status.error')
      return t('status.ok')
    }

    /* -------------------------------------------------------------- icon */

    function AdaptionIcon(props) {
      const size = typeof props?.size === 'number' && props.size > 0 ? props.size : 16
      return h('svg', {
        width: size, height: size, viewBox: '0 0 64 64', role: 'img', 'aria-hidden': 'true',
        style: { display: 'block', borderRadius: '4px', opacity: props?.active === false ? 0.75 : 1 },
      },
        h('rect', { x: 2, y: 2, width: 60, height: 60, rx: 15, fill: '#2563eb' }),
        h('path', { d: 'M32 12 L15 48', fill: 'none', stroke: '#ffffff', strokeWidth: 5.5, strokeLinecap: 'round' }),
        h('path', { d: 'M32 12 L49 48', fill: 'none', stroke: '#e0f2fe', strokeWidth: 5.5, strokeLinecap: 'round' }),
        h('path', { d: 'M22.5 36 H41.5', fill: 'none', stroke: '#ffffff', strokeWidth: 5, strokeLinecap: 'round' }),
        h('circle', { cx: 32, cy: 12, r: 4.2, fill: '#ffffff' }),
      )
    }

    /* ------------------------------------------------------------ account */

    function AccountRow(props) {
      const { account, t, busy, onProbe, onReset, onResetUsage, onToggle, onRemove, confirming,
        edit, editMode, onStartEdit, onCancelEdit, onChangeEdit, onSaveEdit, probeResult,
        onDragStart, onDragOver, onDrop, dragOver } = props
      const usage = account.usage || {}
      const health = account.health || {}
      const totalInput = (usage.inputTokens || 0) + (usage.cacheReadTokens || 0) + (usage.cacheWriteTokens || 0)
      const hasTopUp = account.creditTopUp !== null && account.creditTopUp !== undefined
      const remaining = typeof account.remainingCredits === 'number' ? account.remainingCredits : null

      return h('div', {
        className: 'dsap-account' + (editMode ? ' dsap-account--edit' : '') + (dragOver ? ' dsap-account--over' : ''),
        onDragOver: (e) => { if (e && e.preventDefault) e.preventDefault(); if (onDragOver) onDragOver(account.id) },
        onDrop: (e) => { if (e && e.preventDefault) e.preventDefault(); if (onDrop) onDrop(account.id) },
      },
        h('div', { className: 'dsap-account-head' },
          h('span', {
            className: 'dsap-handle',
            title: t('account.drag'),
            draggable: true,
            onDragStart: (e) => { if (onDragStart) onDragStart(e, account.id) },
            onDragEnd: () => { if (onDragOver) onDragOver('') },
          }, '⋮⋮'),
          h('span', { className: 'dsap-name' }, account.name),
          h('span', { className: 'dsap-key' }, account.keyHint || '—'),
          h('span', { className: badgeClassOf(account) }, statusTextOf(account, t)),
        ),
        h('div', { className: 'dsap-meta' },
          t('account.requests') + ' ' + (usage.requests || 0) + ' · ' +
          t('account.tokens') + ' ' + formatTokens(totalInput) + ' in / ' + formatTokens(usage.outputTokens || 0) + ' out · ' +
          t('account.used') + ' ' + formatCredits(usage.estimatedCredits) + ' credits',
        ),
        hasTopUp ? h('div', { className: remaining !== null && remaining < 0 ? 'dsap-error' : 'dsap-meta' },
          t('account.topUp') + ' ' + formatCredits(account.creditTopUp) + ' · ' + t('account.remaining') + ' ' +
          (remaining === null ? '?' : formatCredits(remaining)) + ' credits',
        ) : null,
        health.lastError ? h('div', { className: 'dsap-error' }, t('account.lastError') + '：' + health.lastError) : null,
        health.lastCheckAt ? h('div', { className: 'dsap-hint' },
          t('account.checked') + ' ' + formatTime(health.lastCheckAt) + (health.lastLatencyMs !== null && health.lastLatencyMs !== undefined ? ' · ' + t('probe.latency') + ' ' + health.lastLatencyMs + ' ms' : ''),
        ) : null,
        h('div', { className: 'dsap-row' },
          h('button', { className: 'dsap-btn dsap-btn--small', disabled: Boolean(busy), onClick: () => onProbe(account.id) },
            busy === ('probe:' + account.id) ? t('account.testing') : t('account.test')),
          h('button', { className: 'dsap-btn dsap-btn--small', disabled: Boolean(busy), onClick: () => onToggle(account) }, account.enabled ? t('account.disable') : t('account.enable')),
          h('button', { className: 'dsap-btn dsap-btn--small', disabled: Boolean(busy), onClick: () => onReset(account.id) }, t('account.reset')),
          h('button', { className: 'dsap-btn dsap-btn--small', disabled: Boolean(busy), onClick: () => onResetUsage(account.id) }, t('account.resetUsage')),
          h('button', { className: 'dsap-btn dsap-btn--small', disabled: Boolean(busy), onClick: () => onRemove(account.id) },
            confirming ? t('account.removeConfirm') : t('account.remove')),
          h('button', { className: 'dsap-btn dsap-btn--small', disabled: Boolean(busy), onClick: () => (editMode ? onCancelEdit() : onStartEdit(account)) },
            editMode ? t('account.editCancel') : t('account.edit')),
        ),
        probeResult
          ? h('div', { className: 'dsap-result ' + (probeResult.ok ? 'dsap-ok' : 'dsap-error') }, probeResult.text)
          : null,
        editMode && edit
          ? h('div', { className: 'dsap-editform' },
              h('input', { className: 'dsap-input', type: 'text', placeholder: t('account.editName'), value: edit.name, onChange: (e) => onChangeEdit({ name: e.target.value }) }),
              h('input', { className: 'dsap-input', type: 'password', placeholder: t('account.editKey'), autoComplete: 'off', value: edit.apiKey, onChange: (e) => onChangeEdit({ apiKey: e.target.value }) }),
              h('input', { className: 'dsap-input', type: 'number', min: 0, step: 'any', placeholder: t('account.editTopUp'), value: edit.topUp, onChange: (e) => onChangeEdit({ topUp: e.target.value }) }),
              h('button', { className: 'dsap-btn dsap-btn--primary dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: () => onSaveEdit(account) },
                busy === ('edit:' + account.id) ? t('account.saving') : t('account.editSave')),
              h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: onCancelEdit }, t('account.editCancel')),
            )
          : null,
      )
    }

    /* ------------------------------------------------------------- panel */

    function AdaptionPanel(props) {
      const t = typeof props?.t === 'function' ? props.t : fallbackT
      const [status, setStatus] = React.useState(null)
      const [error, setError] = React.useState('')
      const [notice, setNotice] = React.useState('')
      const [loaded, setLoaded] = React.useState(false)
      const [busy, setBusy] = React.useState('')
      const [, setTick] = React.useState(0)
      const [confirmId, setConfirmId] = React.useState('')
      const [form, setForm] = React.useState({ name: '', apiKey: '', topUp: '' })
      const [cooldown, setCooldown] = React.useState('30')
      const [contextK, setContextK] = React.useState('512')
      const [probeModel, setProbeModel] = React.useState('')
      const [probes, setProbes] = React.useState({})
      const [bulkText, setBulkText] = React.useState('')
      const [showKeys, setShowKeys] = React.useState(false)
      const [reveal, setReveal] = React.useState(null)
      const [dragId, setDragId] = React.useState('')
      const [dragOverId, setDragOverId] = React.useState('')
      const [editId, setEditId] = React.useState('')
      const [editForm, setEditForm] = React.useState({ name: '', apiKey: '', topUp: '' })

      const setProbe = React.useCallback((key, value) => {
        setProbes((prev) => Object.assign({}, prev, { [key]: value }))
      }, [])

      const refresh = React.useCallback(async () => {
        try {
          const next = await loadStatus()
          if (next && next.ok) {
            setStatus(next)
            setError('')
            setLoaded(true)
          }
        } catch (e) {
          setError((e && e.message) ? e.message : String(e))
          setLoaded(true)
        }
      }, [])

      React.useEffect(() => {
        let disposed = false
        refresh()
        const poll = setInterval(() => { if (!disposed) refresh() }, 20000)
        const ticker = setInterval(() => { if (!disposed) setTick((v) => (v + 1) % 100000) }, 1000)
        return () => { disposed = true; clearInterval(poll); clearInterval(ticker) }
      }, [refresh])

      const models = (status && status.models) || EMPTY
      const accounts = (status && status.accounts) || EMPTY
      const settings = (status && status.settings) || { strategy: 'fill-first', defaultEffort: 'auto', quotaCooldownMinutes: 30 }
      const batch = (status && status.probe) || null
      const batchRunning = Boolean(batch && batch.running)

      React.useEffect(() => {
        if (!batchRunning) return undefined
        const fast = setInterval(() => { refresh() }, 2000)
        return () => clearInterval(fast)
      }, [batchRunning, refresh])

      React.useEffect(() => {
        setCooldown(String(settings.quotaCooldownMinutes ?? 30))
      }, [settings.quotaCooldownMinutes])

      React.useEffect(() => {
        setContextK(String(settings.contextWindowK ?? 512))
      }, [settings.contextWindowK])

      React.useEffect(() => {
        if (models.length === 0) {
          if (probeModel !== '') setProbeModel('')
          return
        }
        if (!models.some((m) => m.id === probeModel)) setProbeModel(models[0].id)
      }, [models, probeModel])

      const runAction = React.useCallback(async (key, payload) => {
        setBusy(key)
        try {
          const response = await postAction(payload)
          if (response && response.status && response.status.ok) setStatus(response.status)
          if (response && response.ok === false) {
            setError((response.error || t('error.action')))
            return null
          }
          setError('')
          return response
        } catch (e) {
          setError(t('error.action') + (e && e.message ? e.message : String(e)))
          return null
        } finally {
          setBusy('')
        }
      }, [t])

      const submitAdd = async (event) => {
        if (event && event.preventDefault) event.preventDefault()
        if (form.apiKey.trim() === '') { setError(t('form.keyRequired')); return }
        setNotice('')
        const response = await runAction('add', {
          action: 'add',
          name: form.name,
          apiKey: form.apiKey,
          creditTopUp: form.topUp === '' ? null : Number(form.topUp),
        })
        if (response && response.ok) {
          setForm({ name: '', apiKey: '', topUp: '' })
          const check = response.result && response.result.check
          if (check && check.ok) {
            setProbe('add', { ok: true, text: t('probe.resultOk') + ' · ' + (check.latencyMs ?? 0) + ' ms · ' + ((check.models && check.models.length) || 0) + ' ' + t('probe.modelsFound') })
          } else if (check) {
            setProbe('add', { ok: false, text: t('probe.resultFail') + '：' + (check.error || '') })
          } else {
            setProbe('add', { ok: true, text: t('form.add') })
          }
        } else if (response) {
          setProbe('add', { ok: false, text: response.error || t('error.action') })
        }
      }

      const probeAccount = async (id) => {
        setNotice('')
        const response = await runAction('probe:' + id, { action: 'probe', accountId: id })
        const result = response && response.result
        if (result && result.ok) setProbe('acct:' + id, { ok: true, text: t('probe.resultOk') + ' · ' + (result.latencyMs ?? 0) + ' ms · ' + ((result.models && result.models.length) || 0) + ' ' + t('probe.modelsFound') })
        else if (result) setProbe('acct:' + id, { ok: false, text: t('probe.resultFail') + '：' + (result.error || '') })
        else if (response) setProbe('acct:' + id, { ok: false, text: response.error || t('error.action') })
      }

      const importCredential = async () => {
        setNotice('')
        const response = await runAction('importCredential', { action: 'importCredential' })
        const result = response && response.result
        if (!result) return
        if (result.imported === false) { setNotice(t('accounts.importExisting')); return }
        const check = result.probe
        if (check && check.ok) setNotice(t('accounts.importDone') + ' · ' + t('probe.resultOk') + ' · ' + (check.latencyMs ?? 0) + ' ms · ' + ((check.models && check.models.length) || 0) + ' ' + t('probe.modelsFound'))
        else if (check) setNotice(t('accounts.importDone') + ' · ' + t('probe.resultFail') + '：' + (check.error || ''))
        else setNotice(t('accounts.importDone'))
      }

      const resetAccount = async (id) => {
        await runAction('reset:' + id, { action: 'reset', id })
      }

      const resetUsage = async (id) => {
        await runAction('resetUsage:' + id, { action: 'resetUsage', id })
      }

      const toggleAccount = async (account) => {
        await runAction('toggle:' + account.id, { action: 'update', id: account.id, enabled: !account.enabled })
      }

      const removeAccount = async (id) => {
        if (confirmId !== id) { setConfirmId(id); return }
        setConfirmId('')
        await runAction('remove:' + id, { action: 'remove', id })
      }

      const onDragStart = (e, id) => {
        setDragId(id)
        try {
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('text/plain', id)
          }
        } catch { /* ignore */ }
      }

      const onDragOverAccount = (id) => {
        if (id === '') { if (dragOverId !== '') setDragOverId(''); return }
        if (dragId && dragId !== id) { if (dragOverId !== id) setDragOverId(id) }
      }

      const onDropAccount = async (targetId) => {
        const source = dragId
        setDragId('')
        setDragOverId('')
        if (!source || !targetId || source === targetId) return
        const ids = accounts.map((a) => a.id)
        const from = ids.indexOf(source)
        const to = ids.indexOf(targetId)
        if (from < 0 || to < 0) return
        ids.splice(from, 1)
        ids.splice(to, 0, source)
        await runAction('reorder', { action: 'reorder', ids })
      }

      const startEdit = (account) => {
        setEditId(account.id)
        setEditForm({
          name: account.name || '',
          apiKey: '',
          topUp: account.creditTopUp === null || account.creditTopUp === undefined ? '' : String(account.creditTopUp),
        })
      }

      const cancelEdit = () => {
        setEditId('')
        setEditForm({ name: '', apiKey: '', topUp: '' })
      }

      const changeEdit = (patch) => setEditForm((prev) => Object.assign({}, prev, patch))

      const saveEdit = async (account) => {
        const name = editForm.name.trim()
        const apiKey = editForm.apiKey.trim()
        const topUp = editForm.topUp.trim()
        const currentTopUp = account.creditTopUp === null || account.creditTopUp === undefined ? '' : String(account.creditTopUp)
        const patch = { action: 'update', id: account.id }
        if (name !== '' && name !== account.name) patch.name = name
        if (apiKey !== '') patch.apiKey = apiKey
        if (topUp !== currentTopUp) patch.creditTopUp = topUp === '' ? null : Number(topUp)
        if (Object.keys(patch).length === 2) { cancelEdit(); return }
        const response = await runAction('edit:' + account.id, patch)
        if (response && response.ok) {
          cancelEdit()
          setNotice(t('settings.saved'))
        }
      }

      const saveSettings = async (patch, key) => {
        const response = await runAction(key || 'settings', Object.assign({ action: 'settings' }, patch))
        if (response && response.ok) setNotice(t('settings.saved'))
      }

      const refreshModels = async () => {
        const response = await runAction('refresh', { action: 'refresh' })
        const result = response && response.result
        if (result) {
          if (result.ok) setNotice(t('models.count') + '：' + result.count + (result.errors && result.errors.length ? ' · ' + result.errors.join('; ') : ''))
          else setNotice(t('models.error') + (result.error || ''))
        }
      }

      const probeSelectedModel = async () => {
        if (!probeModel) return
        setNotice('')
        const response = await runAction('probeModel', { action: 'probe', model: probeModel })
        const result = response && response.result
        if (result) {
          if (result.ok) setProbe('model', { ok: true, text: t('probe.model') + ' ' + (result.model || probeModel) + ' · ' + t('probe.resultOk') + ' · ' + (result.latencyMs ?? 0) + ' ms' })
          else setProbe('model', { ok: false, text: t('probe.model') + ' ' + (result.model || probeModel) + ' · ' + t('probe.resultFail') + '：' + (result.error || '') })
        } else if (response) {
          setProbe('model', { ok: false, text: response.error || t('error.action') })
        }
      }

      const submitBulk = async (event) => {
        if (event && event.preventDefault) event.preventDefault()
        setNotice('')
        const response = await runAction('addBulk', { action: 'addBulk', items: bulkText })
        const result = response && response.result
        if (result) {
          const added = (result.added || []).length
          const skipped = (result.skipped || []).length
          setNotice(fillVars(t('accounts.bulkDone'), { n: added }) + (skipped > 0 ? ' · ' + fillVars(t('accounts.bulkSkipped'), { n: skipped }) : ''))
          if (added > 0) setBulkText('')
        }
      }

      const revealKeysToggle = async () => {
        if (showKeys) { setShowKeys(false); return }
        setNotice('')
        const response = await runAction('revealKeys', { action: 'revealKeys' })
        const result = response && response.result
        if (result && Array.isArray(result.keys)) {
          setReveal(result)
          setShowKeys(true)
        }
      }

      const startBatchProbe = async (action) => {
        setNotice('')
        try {
          await postAction({ action })
          await refresh()
        } catch (e) {
          setError(t('error.action') + ((e && e.message) ? e.message : String(e)))
        }
      }

      if (!loaded) {
        return h('div', { className: 'dsap-page' }, h('div', { className: 'dsap-hint' }, t('loading')))
      }

      return h('div', { className: 'dsap-page' },
        h('div', { className: 'dsap-header' },
          h('div', null,
            h('div', { className: 'dsap-title' }, t('title')),
            h('div', { className: 'dsap-sub' }, t('subtitle')),
          ),
          h('button', { className: 'dsap-btn', disabled: Boolean(busy), onClick: () => { setNotice(''); refresh() } }, t('reload')),
        ),
        error ? h('div', { className: 'dsap-error' }, t('error.load') + error) : null,
        notice ? h('div', { className: 'dsap-ok' }, notice) : null,
        h('div', { className: 'dsap-notice' }, t('banner.usage'), h('br'), t('banner.storage')),

        h('section', { className: 'dsap-card' },
          h('div', { className: 'dsap-card-head' },
            h('div', { className: 'dsap-card-title' }, t('accounts.title')),
          ),
          h('div', { className: 'dsap-hint' }, t('accounts.hint')),
          accounts.length === 0
            ? h('div', { className: 'dsap-empty' }, t('accounts.empty'))
            : accounts.map((account) => h(AccountRow, {
                key: account.id,
                index: accounts.findIndex((a) => a.id === account.id),
                account,
                t,
                busy,
                confirming: confirmId === account.id,
                onProbe: probeAccount,
                onReset: resetAccount,
                onResetUsage: resetUsage,
                onToggle: toggleAccount,
                onRemove: removeAccount,
                edit: editForm,
                editMode: editId === account.id,
                onStartEdit: startEdit,
                onCancelEdit: cancelEdit,
                onChangeEdit: changeEdit,
                onSaveEdit: saveEdit,
                probeResult: probes['acct:' + account.id],
                onDragStart,
                onDragOver: onDragOverAccount,
                onDrop: onDropAccount,
                dragOver: dragId !== '' && dragOverId === account.id && dragId !== account.id,
              })),
          h('form', { className: 'dsap-form', onSubmit: submitAdd },
            h('input', { className: 'dsap-input', type: 'text', placeholder: t('form.name'), value: form.name, onChange: (e) => setForm(Object.assign({}, form, { name: e.target.value })) }),
            h('input', { className: 'dsap-input', type: 'password', placeholder: t('form.key'), autoComplete: 'off', value: form.apiKey, onChange: (e) => setForm(Object.assign({}, form, { apiKey: e.target.value })) }),
            h('input', { className: 'dsap-input', type: 'number', min: 0, step: 'any', placeholder: t('form.topUp'), value: form.topUp, onChange: (e) => setForm(Object.assign({}, form, { topUp: e.target.value })) }),
            h('button', { className: 'dsap-btn dsap-btn--primary', type: 'submit', disabled: Boolean(busy) }, busy === 'add' ? t('form.adding') : t('form.add')),
          ),
          probes.add ? h('div', { className: 'dsap-result ' + (probes.add.ok ? 'dsap-ok' : 'dsap-error') }, probes.add.text) : null,
          status && status.dshCredential && status.dshCredential.configured
            ? h('div', { className: 'dsap-hint' },
                t('accounts.importHint'),
                h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: importCredential }, busy === 'importCredential' ? t('accounts.importing') : t('accounts.import')),
              )
            : null,
          h('div', { className: 'dsap-hint' }, t('accounts.bulk')),
          h('form', { className: 'dsap-form', onSubmit: submitBulk },
            h('textarea', {
              className: 'dsap-input',
              rows: 3,
              placeholder: t('accounts.bulkPlaceholder'),
              value: bulkText,
              onChange: (e) => setBulkText(e.target.value),
              style: { flex: '1 1 260px', resize: 'vertical', fontFamily: 'ui-monospace,SFMono-Regular,Menlo,monospace' },
            }),
            h('button', { className: 'dsap-btn', type: 'submit', disabled: Boolean(busy) || bulkText.trim() === '' },
              busy === 'addBulk' ? t('accounts.bulkImporting') : t('accounts.bulkAdd')),
          ),
          h('div', { className: 'dsap-row' },
            h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: revealKeysToggle },
              showKeys ? t('accounts.hideKeys') : t('accounts.showKeys')),
          ),
          showKeys && reveal && Array.isArray(reveal.keys)
            ? h('div', { className: 'dsap-models' },
                reveal.keys.map((k) => h('span', {
                  key: k.id,
                  className: 'dsap-chip',
                  style: { fontFamily: 'ui-monospace,SFMono-Regular,Menlo,monospace' },
                  title: k.apiKey,
                }, k.name + ' · ' + k.apiKey)),
              )
            : null,
        ),

        h('section', { className: 'dsap-card' },
          h('div', { className: 'dsap-card-title' }, t('settings.title')),
          h('div', { className: 'dsap-row' },
            h('span', { className: 'dsap-meta' }, t('settings.strategy')),
            h('select', {
              className: 'dsap-select',
              value: settings.strategy,
              disabled: Boolean(busy),
              onChange: (e) => { setNotice(''); saveSettings({ strategy: e.target.value }, 'strategy') },
            },
              h('option', { value: 'fill-first' }, t('settings.strategy.fill-first')),
              h('option', { value: 'round-robin' }, t('settings.strategy.round-robin')),
              h('option', { value: 'least-used' }, t('settings.strategy.least-used')),
            ),
          ),
          h('div', { className: 'dsap-row' },
            h('span', { className: 'dsap-meta' }, t('settings.defaultEffort')),
            h('select', {
              className: 'dsap-select',
              value: settings.defaultEffort,
              disabled: Boolean(busy),
              onChange: (e) => { setNotice(''); saveSettings({ defaultEffort: e.target.value }, 'effort') },
            },
              h('option', { value: 'auto' }, t('settings.effort.auto')),
              ((status && status.efforts) || EMPTY).map((effort) => h('option', { key: effort.id, value: effort.id }, effort.name)),
            ),
          ),
          h('div', { className: 'dsap-row' },
            h('span', { className: 'dsap-meta' }, t('settings.quotaCooldown')),
            h('input', {
              className: 'dsap-input',
              type: 'number',
              min: 1,
              step: 1,
              style: { width: '90px' },
              value: cooldown,
              disabled: Boolean(busy),
              onChange: (e) => setCooldown(e.target.value),
            }),
            h('button', {
              className: 'dsap-btn dsap-btn--small',
              disabled: Boolean(busy),
              onClick: () => {
                const value = Number(cooldown)
                if (!Number.isFinite(value) || value <= 0) { setError(t('settings.quotaCooldown')); return }
                saveSettings({ quotaCooldownMinutes: value }, 'settings')
              },
            }, t('settings.save')),
          ),
          h('div', { className: 'dsap-row' },
            h('span', { className: 'dsap-meta' }, t('settings.contextWindow')),
            h('input', {
              className: 'dsap-input',
              type: 'number',
              min: 1,
              step: 1,
              style: { width: '90px' },
              value: contextK,
              disabled: Boolean(busy),
              onChange: (e) => setContextK(e.target.value),
            }),
            h('button', {
              className: 'dsap-btn dsap-btn--small',
              disabled: Boolean(busy),
              onClick: () => {
                const value = Number(contextK)
                if (!Number.isFinite(value) || value <= 0) { setError(t('settings.contextWindow')); return }
                saveSettings({ contextWindowK: value }, 'context')
              },
            }, t('settings.saveContext')),
          ),
        ),

        h('section', { className: 'dsap-card' },
          h('div', { className: 'dsap-card-head' },
            h('div', { className: 'dsap-card-title' }, t('models.title') + (models.length > 0 ? ' · ' + models.length : '')),
            h('button', { className: 'dsap-btn dsap-btn--small', disabled: Boolean(busy), onClick: refreshModels }, busy === 'refresh' ? t('models.refreshing') : t('models.refresh')),
          ),
          h('div', { className: 'dsap-hint' }, t('models.hint')),
          models.length === 0
            ? h('div', { className: 'dsap-empty' }, t('models.empty'))
            : h('div', { className: 'dsap-models' }, models.map((m) => h('span', { key: m.id, className: 'dsap-chip', title: m.id + (m.contextWindow ? ' · ' + t('models.context') + ' ' + m.contextWindow + ' tokens' : '') }, m.name + (m.contextWindow ? ' · ' + formatTokens(m.contextWindow) : '')))),
          status && status.lastRefreshAt ? h('div', { className: 'dsap-hint' }, t('models.lastRefresh') + '：' + formatTime(status.lastRefreshAt)) : null,
          status && status.lastRefreshError ? h('div', { className: 'dsap-error' }, t('models.error') + status.lastRefreshError) : null,
        ),

        h('section', { className: 'dsap-card' },
          h('div', { className: 'dsap-card-title' }, t('probe.title')),
          h('div', { className: 'dsap-hint' }, t('probe.hint')),
          h('div', { className: 'dsap-row' },
            h('span', { className: 'dsap-meta' }, t('probe.model')),
            h('select', {
              className: 'dsap-select',
              value: probeModel,
              disabled: Boolean(busy) || models.length === 0,
              onChange: (e) => setProbeModel(e.target.value),
            }, models.map((m) => h('option', { key: m.id, value: m.id }, m.name + ' (' + m.id + ')'))),
            h('button', { className: 'dsap-btn dsap-btn--small', disabled: Boolean(busy) || !probeModel, onClick: probeSelectedModel },
              busy === 'probeModel' ? t('account.testing') : t('probe.run')),
          ),
          probes.model ? h('div', { className: 'dsap-result ' + (probes.model.ok ? 'dsap-ok' : 'dsap-error') }, probes.model.text) : null,
          h('div', { className: 'dsap-row' },
            h('button', {
              className: 'dsap-btn dsap-btn--small',
              disabled: Boolean(busy) || batchRunning,
              onClick: () => startBatchProbe('probeAll'),
            }, t('probe.batch')),
            h('button', {
              className: 'dsap-btn dsap-btn--small',
              disabled: Boolean(busy) || batchRunning || models.length === 0,
              onClick: () => startBatchProbe('probeAllModels'),
            }, t('probe.batchModels')),
            h('span', { className: 'dsap-hint' }, t('probe.batchModelHint')),
          ),
          batch ? h('div', { className: 'dsap-hint' },
            batch.running
              ? fillVars(t('probe.batchRunning'), { d: batch.done, t: batch.total })
              : (batch.error ? t('error.action') + batch.error : fillVars(t('probe.batchDone'), { n: batch.total })),
          ) : null,
          batch && Array.isArray(batch.results) && batch.results.length > 0
            ? h('div', { className: 'dsap-models' },
                batch.results.map((r) => h('span', {
                  key: r.id,
                  className: 'dsap-chip',
                  style: r.ok ? undefined : { color: 'var(--dsw-alias-state-error-primary,#ef4444)' },
                  title: (r.error ? r.error + ' · ' : '') + 'HTTP ' + (r.status || 0) + ' · ' + (r.latencyMs ?? 0) + ' ms' + (r.accountName ? ' · ' + r.accountName : ''),
                }, (r.ok ? '✓ ' : '✗ ') + r.name)),
              )
            : null,
        ),
      )
    }

    /* -------------------------------------------------------------- apply */

    const namespace = 'settings.adaption-connect'
    const inject = ['slots', 'locale']
    const name = 'dsh-adaption-connect'

    function apply(ctx) {
      try {
        ensureStyles()
        ctx.effect(() => ctx.locale.register(namespace, MESSAGES), 'dsh-adaption-connect: settings copy')
        const t = ctx.locale.bind(namespace)
        const disposers = []
        try {
          const dispose = ctx.slots.inject('settings.section', () => {
            const inner = []
            inner.push(ctx.slots.register({
              name: 'settings.section',
              id: 'adaption-connect',
              order: 36,
              label: () => t('nav.panel'),
              locale: namespace,
              inject: () => ({ t, surface: 'settings' }),
            }, AdaptionPanel))
            try {
              const iconInject = ctx.slots.inject('settings.section.icon', () => {
                const iconDisposer = ctx.slots.register({
                  name: 'settings.section.icon',
                  id: 'adaption-connect',
                  locale: namespace,
                }, (iconProps) => {
                  const size = typeof iconProps?.size === 'number' ? iconProps.size : 16
                  return h(AdaptionIcon, { size, active: iconProps?.active })
                })
                inner.push(iconDisposer)
                return iconDisposer
              })
              if (typeof iconInject === 'function') inner.push(iconInject)
            } catch (error) {
              console.error('[dsh-adaption-connect] settings nav icon failed to register:', error)
            }
            return () => {
              for (const d of inner) { try { if (typeof d === 'function') d() } catch { /* ignore */ } }
            }
          })
          if (typeof dispose === 'function') disposers.push(dispose)
        } catch (error) {
          console.error('[dsh-adaption-connect] settings section failed to register:', error)
        }
        ctx.effect(() => () => {
          for (const d of disposers) { try { if (typeof d === 'function') d() } catch { /* ignore */ } }
        })
      } catch (error) {
        console.error('[dsh-adaption-connect] client apply failed:', error)
      }
    }

    exports.apply = apply
    exports.inject = inject
    exports.name = name
    return module.exports
  },
})
