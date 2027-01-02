/*
 * dsh-adaption-connect — browser half (settings page).
 *
 * Registers one `settings.section` entry ("Adaption") that manages the host
 * pool through /plugins/dsh-adaption-connect/status and .../action.
 *
 * Layout follows DSH's settings panel conventions: a tab strip (Accounts /
 * Models / Settings), WorkBuddy-style account rows (order badge,
 * status, credits block, actions), system button tokens instead of hard-coded
 * colors, and model names that carry their context length (M) and input
 * credit multiplier (credits/1M tokens).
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
    const DEFAULT_CONTEXT_K = 4096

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
        'err.auth': 'API Key 无效或已失效',
        'err.quota': '额度用尽，请充值或更换账号',
        'err.rate': '触发限流，请稍后重试',
        'err.context': '请求超出模型上下文上限',
        'err.effort': '当前模型不支持该思考深度',
        'err.model': '模型或接口不存在',
        'err.timeout': '请求超时，请稍后重试',
        'err.interrupted': '连接中断，请稍后重试',
        'err.network': '无法连接 Adaption 服务，请检查网络后重试',
        'err.server': '上游服务暂时不可用，请稍后重试',
        'err.badRequest': '请求参数无效',
        'err.parse': '上游返回了无法解析的响应',
        'err.unknown': '请求失败，请稍后重试',
        'banner.usage': '提示：Adaption 没有提供余额查询接口。页面上显示的“消耗估算 / 剩余估算”是按 Adaption 公布的每百万 token 价格与本地 token 统计计算出来的，仅供参考，不是官方余额。',
        'banner.storage': '账号、策略和模型列表保存在 DSH 的设置中（API Key 以 secret 角色保存）；用量与健康状态保存在本机 ~/.dsh/adaption-connect/state.json。',
        'tab.accounts': '账号',
        'tab.models': '模型',
        'tab.settings': '设置',
        'accounts.title': '账号池',
        'accounts.empty': '还没有账号。在下面填写一个 Adaption API Key 即可开始使用。',
        'accounts.importHint': 'DSH 凭据里已保存 ADAPTIONLABS_API_KEY：',
        'accounts.import': '从 DSH 凭据导入',
        'accounts.importing': '导入中…',
        'accounts.importDone': '已从 DSH 凭据导入账号',
        'accounts.importExisting': '该 DSH 凭据已在账号池中',
        'accounts.hint': '拖动账号左侧的把手调整使用顺序；“顺序”策略会一直使用最上面的可用账号，直到额度用尽或出错才换下一个。带“当前使用”标记的是下一个请求会用的账号。',
        'accounts.current': '当前使用',
        'accounts.currentPill': '当前使用：',
        'accounts.order': '使用顺序',
        'accounts.remainingShort': '剩余估算',
        'accounts.noTopUp': '未设置充值额度',
        'accounts.topUpShort': '充值',
        'accounts.usedShort': '已用',
        'add.title': '添加账号',
        'form.name': '名称（可选）',
        'form.key': 'API Key（pt_live_…）',
        'form.keyRequired': '请填写 API Key',
        'form.topUp': '充值 credits（可选）',
        'form.add': '添加并检测',
        'form.adding': '添加中…',
        'account.test': '检测',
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
        'settings.title': '策略与上下文',
        'settings.strategy': '选号策略',
        'settings.strategy.round-robin': '每个成功请求后切换到下一个账号',
        'settings.strategy.fill-first': '先用最上面的账号，用尽或失败后换下一个',
        'settings.strategy.least-used': '优先选最近请求最少、消耗最少的账号',
        'settings.strategy.fill-first.short': '顺序（fill-first）',
        'settings.strategy.round-robin.short': '轮询（round-robin）',
        'settings.strategy.least-used.short': '负载均衡（least-used）',
        'settings.defaultEffort': '默认思考深度',
        'settings.effort.auto': '自动（不发送，由 Adaption 决定）',
        'settings.effortHint': '自动时不发送 reasoning_effort；手动档位若超出某个模型支持的范围，会自动回退到该模型可用的档位。',
        'settings.quotaCooldown': '额度用尽后的冷却时间（分钟）',
        'settings.quotaCooldownHint': '账号因额度用尽（402）被跳过多久后再次尝试。',
        'settings.invalidCooldown': '冷却时间必须是正数（分钟）',
        'settings.invalidContext': '上下文大小必须是正数（K tokens）',
        'settings.save': '保存',
        'settings.contextWindow': '上下文大小上限（K tokens）',
        'settings.contextWindowHint': '默认 4096（最大）。每个模型实际取“自身最大上下文”与“该值 × 1024”的较小者，并把结果显示在模型名后面（如 1M）；若经 bili 代理调用，请同步其上下文声明。',
        'settings.saveContext': '保存',
        'settings.saved': '已保存',
        'models.title': '模型列表',
        'models.refresh': '刷新模型列表',
        'models.refreshing': '刷新中…',
        'models.hint': '从已启用账号的 Adaption /models?type=hosted 拉取；刷新后会通知 DSH 更新模型选择器。',
        'models.priceHint': '模型名后缀为“上下文长度 · 倍率”：上下文单位为 M（1024 × 1024 tokens），倍率为输入单价（credits / 1M tokens）。',
        'models.empty': '还没有模型，点击“刷新模型列表”获取。',
        'models.lastRefresh': '上次刷新',
        'models.error': '刷新失败：',
        'models.count': '个模型',
        'models.context': '上下文',
        'models.maxOut': '最大输出',
        'models.input': '输入',
        'models.cached': '缓存',
        'models.output': '输出',
        'models.perM': 'credits/1M',
        'probe.accountsTitle': '账号检测',
        'probe.accountsHint': '检测全部已启用账号：只请求模型列表，不消耗 credits；结果显示在各账号卡片中。',
        'probe.modelsTitle': '模型检测',
        'probe.modelsHint': '选择模型后点“检测模型”，或用第一个可用账号“检测全部模型”。检测会发送一条最小对话请求（最多 8 tokens，消耗少量 credits），结果显示在对应模型卡片中。',
        'probe.model': '模型',
        'probe.run': '检测模型',
        'probe.resultOk': '可用',
        'probe.resultFail': '不可用',
        'probe.modelsFound': '个模型',
        'probe.viaAccount': '账号',
        'probe.latency': '耗时',
        'accounts.bulk': '批量导入（每行一个 Key）',
        'accounts.bulkTitle': '批量导入',
        'accounts.bulkPlaceholder': '每行一个 API Key（pt_live_…）；空白行和重复 Key 会被忽略',
        'accounts.bulkAdd': '批量导入',
        'accounts.bulkImporting': '导入中…',
        'accounts.bulkDone': '已导入 {n} 个账号',
        'accounts.bulkSkipped': '跳过 {n} 个（空白或重复）',
        'accounts.showKeys': '显示完整 Key',
        'accounts.hideKeys': '隐藏完整 Key',
        'probe.batch': '检测全部账号',
        'probe.batchRunning': '检测中（{d}/{t}）…',
        'probe.batchModels': '检测全部模型',
        'probe.batchDone': '上次检测完成，共 {n} 个目标',
        'probe.batchError': '检测失败：',
      },
      en: {
        'nav.panel': 'Adaption',
        'title': 'Adaption Pool',
        'subtitle': 'Pool several Adaption API keys behind one provider: requests automatically move to the next account when quota runs out, the key is rate limited, or it stops working.',
        'reload': 'Refresh',
        'loading': 'Loading…',
        'error.load': 'Could not load the pool status: ',
        'error.action': 'Request failed: ',
        'err.auth': 'Invalid or revoked API key',
        'err.quota': 'Quota exhausted — top up or use another account',
        'err.rate': 'Rate limited — try again shortly',
        'err.context': 'Request exceeds the model context window',
        'err.effort': 'This model does not support that reasoning depth',
        'err.model': 'Model or endpoint not found',
        'err.timeout': 'Request timed out — try again shortly',
        'err.interrupted': 'Connection interrupted — try again shortly',
        'err.network': 'Cannot reach Adaption — check your network and try again',
        'err.server': 'Upstream service is temporarily unavailable',
        'err.badRequest': 'Invalid request parameters',
        'err.parse': 'The upstream returned an unreadable response',
        'err.unknown': 'Request failed — try again shortly',
        'banner.usage': 'Note: Adaption has no balance endpoint. The "estimated usage / remaining" numbers below are local estimates computed from published per-million-token credits prices and observed token counts — not an official balance.',
        'banner.storage': 'Accounts, strategy and the model list live in DSH settings (API keys use the secret role); usage and health state are stored at ~/.dsh/adaption-connect/state.json.',
        'tab.accounts': 'Accounts',
        'tab.models': 'Models',
        'tab.settings': 'Settings',
        'accounts.title': 'Accounts',
        'accounts.empty': 'No accounts yet. Add an Adaption API key below to get started.',
        'accounts.importHint': 'DSH credentials already hold ADAPTIONLABS_API_KEY: ',
        'accounts.import': 'Import from DSH credentials',
        'accounts.importing': 'Importing…',
        'accounts.importDone': 'Imported the account from DSH credentials',
        'accounts.importExisting': 'That DSH credential is already in the pool',
        'accounts.hint': 'Drag the handle at the left of an account to change its order. The default "fill-first" strategy keeps using the first usable account until it fails or runs out. The "In use" badge marks the account the next request will use.',
        'accounts.current': 'In use',
        'accounts.currentPill': 'In use: ',
        'accounts.order': 'Pool order',
        'accounts.remainingShort': 'estimated left',
        'accounts.noTopUp': 'No top-up set',
        'accounts.topUpShort': 'top-up',
        'accounts.usedShort': 'used',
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
        'settings.title': 'Strategy & context',
        'settings.strategy': 'Account selection',
        'settings.strategy.round-robin': 'Advance to the next account after each successful request',
        'settings.strategy.fill-first': 'Use the first account until it fails or runs out',
        'settings.strategy.least-used': 'Prefer the account with the fewest recent requests and lowest spend',
        'settings.strategy.fill-first.short': 'Fill-first (default)',
        'settings.strategy.round-robin.short': 'Round-robin',
        'settings.strategy.least-used.short': 'Least-used',
        'settings.defaultEffort': 'Default reasoning depth',
        'settings.effort.auto': 'Auto (omit; let Adaption decide)',
        'settings.effortHint': 'Auto sends no reasoning_effort; a manual level the model does not support falls back to that model\'s supported levels.',
        'settings.quotaCooldown': 'Cooldown after quota exhaustion (minutes)',
        'settings.quotaCooldownHint': 'How long an account is skipped after a quota (402) failure before it is tried again.',
        'settings.invalidCooldown': 'Cooldown must be a positive number of minutes',
        'settings.invalidContext': 'Context size must be a positive number of K tokens',
        'settings.save': 'Save',
        'settings.contextWindow': 'Context size cap (K tokens)',
        'settings.contextWindowHint': 'Default 4096 (the largest allowed). Each model uses the smaller of its own maximum context and this value × 1024, and the effective size is shown after its name (e.g. 1M). If requests go through the bili proxy, keep its context declaration in sync.',
        'settings.saveContext': 'Save',
        'settings.saved': 'Saved',
        'models.title': 'Model list',
        'models.refresh': 'Refresh models',
        'models.refreshing': 'Refreshing…',
        'models.hint': 'Fetched from Adaption /models?type=hosted using enabled accounts; refreshing notifies DSH so its model picker updates.',
        'models.priceHint': 'Model name suffix: "context length · multiplier". Context is in M (1024 × 1024 tokens); the multiplier is the input rate in credits per 1M tokens.',
        'models.empty': 'No models yet. Click "Refresh models".',
        'models.lastRefresh': 'Last refresh',
        'models.error': 'Refresh failed: ',
        'models.count': 'models',
        'models.context': 'context',
        'models.maxOut': 'max output',
        'models.input': 'input',
        'models.cached': 'cached',
        'models.output': 'output',
        'models.perM': 'credits/1M',
        'probe.accountsTitle': 'Account checks',
        'probe.accountsHint': 'Checks every enabled account by listing models (no credits); each result appears in its account card.',
        'probe.modelsTitle': 'Model checks',
        'probe.modelsHint': 'Pick a model and press "Test model", or use "Test all models" with the first usable account. Each check sends a minimal chat request (at most 8 tokens, a small credit cost); the result appears in that model\'s card.',
        'probe.model': 'Model',
        'probe.run': 'Test model',
        'probe.resultOk': 'Available',
        'probe.resultFail': 'Unavailable',
        'probe.modelsFound': 'models found',
        'probe.viaAccount': 'via',
        'probe.latency': 'latency',
        'accounts.bulk': 'Bulk import (one key per line)',
        'accounts.bulkTitle': 'Bulk import',
        'accounts.bulkPlaceholder': 'One API key per line (pt_live_…); blank lines and duplicates are ignored',
        'accounts.bulkAdd': 'Import',
        'accounts.bulkImporting': 'Importing…',
        'accounts.bulkDone': 'Imported {n} accounts',
        'accounts.bulkSkipped': 'Skipped {n} (blank or duplicate)',
        'accounts.showKeys': 'Show full keys',
        'accounts.hideKeys': 'Hide full keys',
        'probe.batch': 'Test all accounts',
        'probe.batchRunning': 'Checking… ({d}/{t})',
        'probe.batchModels': 'Test all models',
        'probe.batchDone': 'Last check finished: {n} targets',
        'probe.batchError': 'Check failed: ',
      },
    }

    const TABS = [
      { id: 'accounts', label: 'tab.accounts' },
      { id: 'models', label: 'tab.models' },
      { id: 'settings', label: 'tab.settings' },
    ]

    function fallbackT(key) { return key }

    function fillVars(text, vars) {
      return String(text || '').replace(/\{(\w+)\}/gu, (m, k) => (vars && vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m))
    }

    /* ------------------------------------------------------------- styles */

    const STYLE_ID = 'dsap-styles'
    const CSS = `
.dsap-page{display:flex;flex-direction:column;gap:12px;padding:2px 0 28px;color:var(--dsw-alias-label-primary,#f9fafb);font-size:13px;min-width:0}
.dsap-header{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
.dsap-title{font-size:18px;font-weight:600;line-height:24px}
.dsap-sub{font-size:12px;line-height:1.55;color:var(--dsw-alias-label-tertiary,#adb2b8);margin-top:4px;max-width:600px}
.dsap-head-right{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.dsap-current-pill{display:inline-flex;align-items:center;gap:2px;border:1px solid var(--dsw-alias-state-success-primary,#22c55e);border-radius:999px;padding:3px 10px;font-size:11px;line-height:1.6;color:var(--dsw-alias-label-secondary,#cfd3d6);white-space:nowrap;max-width:280px;overflow:hidden;text-overflow:ellipsis}
.dsap-current-pill b{color:var(--dsw-alias-label-primary,#f9fafb);font-weight:600}
.dsap-tabs{display:flex;align-items:center;gap:2px;border-bottom:1px solid var(--dsw-alias-border-l1,#ffffff0f);margin-top:2px;overflow-x:auto}
.dsap-tab{appearance:none;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--dsw-alias-label-tertiary,#adb2b8);font:inherit;font-size:13px;font-weight:600;line-height:20px;padding:7px 11px;margin-bottom:-1px;cursor:pointer;white-space:nowrap}
.dsap-tab:hover:not(.dsap-tab--active){color:var(--dsw-alias-label-primary,#f9fafb)}
.dsap-tab--active{color:var(--dsw-alias-label-primary,#f9fafb);border-bottom-color:var(--dsw-alias-brand-primary,#f9fafb)}
.dsap-tab:focus-visible{outline:2px solid var(--dsw-alias-button-info-fill,#7aaaff);outline-offset:-2px;border-radius:6px}
.dsap-panel{display:flex;flex-direction:column;gap:12px;min-width:0}
.dsap-card{border:1px solid var(--dsw-alias-border-l2,#ffffff1f);background:var(--dsw-alias-bg-layer-1,#232324);border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:10px;min-width:0}
.dsap-card-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.dsap-card-title{font-size:14px;font-weight:600;line-height:20px}
.dsap-hint{font-size:12px;line-height:1.55;color:var(--dsw-alias-label-tertiary,#adb2b8)}
.dsap-notice{font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary,#cfd3d6);border:1px solid var(--dsw-alias-border-l1,#ffffff0f);border-radius:8px;padding:8px 10px;background:var(--dsw-alias-bg-layer-2,#2c2c2e)}
.dsap-error{font-size:12px;line-height:1.5;color:var(--dsw-alias-state-error-primary,#f25a5a);word-break:break-word}
.dsap-ok{font-size:12px;line-height:1.5;color:var(--dsw-alias-state-success-primary,#22c55e);word-break:break-word}
.dsap-btn{appearance:none;font:inherit;border:1px solid var(--dsw-alias-border-l2,#ffffff1f);background:var(--dsw-alias-bg-layer-2,#2c2c2e);color:var(--dsw-alias-label-primary,#f9fafb);border-radius:8px;padding:6px 12px;font-size:12px;line-height:1.25;cursor:pointer;white-space:nowrap}
.dsap-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,#ffffff14)}
.dsap-btn:disabled{opacity:.5;cursor:not-allowed}
.dsap-btn:focus-visible{outline:2px solid var(--dsw-alias-button-info-fill,#7aaaff);outline-offset:1px}
.dsap-btn--primary{background:var(--dsw-alias-button-primary-fill,#f9fafb);border-color:transparent;color:var(--dsw-alias-label-primary-foreground,#0f1115);font-weight:600}
.dsap-btn--primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,#ebeef2)}
.dsap-btn--danger{color:var(--dsw-alias-state-error-primary,#f25a5a)}
.dsap-btn--confirm{background:var(--dsw-alias-state-error-primary,#f25a5a);border-color:transparent;color:#fff;font-weight:600}
.dsap-btn--small{padding:4px 9px;font-size:11px;border-radius:7px}
.dsap-input,.dsap-select{font:inherit;border:1px solid var(--dsw-alias-border-l2,#ffffff1f);background:var(--dsw-alias-bg-base,#151517);color:var(--dsw-alias-label-primary,#f9fafb);border-radius:8px;padding:7px 9px;font-size:12px;line-height:1.4;min-width:0;box-sizing:border-box}
.dsap-input::placeholder{color:var(--dsw-alias-label-tertiary,#adb2b8);opacity:.7}
.dsap-input:focus,.dsap-select:focus{outline:2px solid var(--dsw-alias-button-info-fill,#7aaaff);outline-offset:-1px;border-color:transparent}
.dsap-form{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.dsap-form .dsap-input{flex:1 1 150px}
.dsap-account{border:1px solid var(--dsw-alias-border-l1,#ffffff0f);background:var(--dsw-alias-bg-layer-2,#2c2c2e);border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:8px;min-width:0}
.dsap-account:hover{border-color:var(--dsw-alias-border-l2,#ffffff1f)}
.dsap-account--current{background:color-mix(in srgb,var(--dsw-alias-brand-primary,#f9fafb) 7%,var(--dsw-alias-bg-layer-2,#2c2c2e));box-shadow:inset 3px 0 0 var(--dsw-alias-brand-primary,#f9fafb)}
.dsap-account--over{outline:1px dashed var(--dsw-alias-brand-primary,#f9fafb);outline-offset:1px}
.dsap-account--edit{border-color:var(--dsw-alias-button-info-fill,#7aaaff)}
.dsap-account-main{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;min-width:0}
.dsap-account-ident{display:flex;align-items:flex-start;gap:8px;min-width:0;flex:1 1 auto}
.dsap-account-text{display:flex;flex-direction:column;gap:3px;min-width:0;flex:1 1 auto}
.dsap-account-name-line{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.dsap-order{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:var(--dsw-alias-bg-layer-3,#353638);color:var(--dsw-alias-label-secondary,#cfd3d6);font-size:10px;font-weight:600;line-height:1}
.dsap-name{font-size:13px;font-weight:600;line-height:20px;overflow-wrap:anywhere}
.dsap-key{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:var(--dsw-alias-label-tertiary,#adb2b8);overflow-wrap:anywhere}
.dsap-badge{display:inline-flex;align-items:center;gap:4px;border-radius:999px;padding:1px 8px;font-size:11px;line-height:1.6;border:1px solid var(--dsw-alias-border-l2,#ffffff1f);white-space:nowrap}
.dsap-badge--ok{color:var(--dsw-alias-state-success-primary,#22c55e);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary,#22c55e) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#22c55e) 10%,transparent)}
.dsap-badge--warn{color:var(--dsw-alias-state-warn-primary,#f59e0b);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 10%,transparent)}
.dsap-badge--err{color:var(--dsw-alias-state-error-primary,#f25a5a);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary,#f25a5a) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#f25a5a) 10%,transparent)}
.dsap-current{display:inline-flex;align-items:center;border-radius:999px;padding:1px 8px;font-size:11px;line-height:1.6;font-weight:600;white-space:nowrap;color:var(--dsw-alias-state-success-primary,#22c55e);border:1px solid color-mix(in srgb,var(--dsw-alias-state-success-primary,#22c55e) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#22c55e) 10%,transparent)}
.dsap-meta{font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary,#cfd3d6);word-break:break-word}
.dsap-credits{flex:0 0 auto;display:flex;flex-direction:column;align-items:flex-end;gap:1px;text-align:right;min-width:112px}
.dsap-credits-num{font-size:18px;font-weight:600;line-height:22px;color:var(--dsw-alias-label-primary,#f9fafb);font-variant-numeric:tabular-nums}
.dsap-credits-num--low{color:var(--dsw-alias-state-error-primary,#f25a5a)}
.dsap-credits-label{font-size:11px;color:var(--dsw-alias-label-tertiary,#adb2b8);line-height:1.5}
.dsap-credits-sub{font-size:11px;color:var(--dsw-alias-label-tertiary,#adb2b8);line-height:1.5}
.dsap-account-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;border-top:1px solid var(--dsw-alias-border-l1,#ffffff0f);padding-top:8px}
.dsap-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.dsap-handle{cursor:grab;user-select:none;color:var(--dsw-alias-label-tertiary,#adb2b8);padding:1px 2px;font-size:14px;line-height:1;letter-spacing:-1px;flex:0 0 auto}
.dsap-handle:active{cursor:grabbing}
.dsap-editform{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding-top:8px;border-top:1px dashed var(--dsw-alias-border-l2,#ffffff1f)}
.dsap-editform .dsap-input{flex:1 1 160px}
.dsap-list{display:flex;flex-direction:column;gap:6px;min-width:0}
.dsap-model{display:flex;align-items:center;justify-content:space-between;gap:12px;border:1px solid var(--dsw-alias-border-l1,#ffffff0f);background:var(--dsw-alias-bg-layer-2,#2c2c2e);border-radius:10px;padding:9px 12px;min-width:0}
.dsap-model-main{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 auto}
.dsap-model-name{font-size:13px;font-weight:600;line-height:20px;overflow-wrap:anywhere}
.dsap-model-id{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:var(--dsw-alias-label-tertiary,#adb2b8);overflow-wrap:anywhere}
.dsap-model-side{display:flex;flex-direction:column;align-items:flex-end;gap:2px;flex:0 0 auto;text-align:right}
.dsap-tags{display:flex;align-items:center;gap:4px;flex-wrap:wrap;justify-content:flex-end}
.dsap-tag{border:1px solid var(--dsw-alias-border-l2,#ffffff1f);border-radius:999px;padding:1px 8px;font-size:11px;line-height:1.6;color:var(--dsw-alias-label-secondary,#cfd3d6);background:var(--dsw-alias-bg-layer-1,#232324);white-space:nowrap}
.dsap-price{font-size:11px;color:var(--dsw-alias-label-tertiary,#adb2b8);line-height:1.5}
.dsap-chips{display:flex;flex-wrap:wrap;gap:6px}
.dsap-chip{border:1px solid var(--dsw-alias-border-l2,#ffffff1f);border-radius:999px;padding:2px 9px;font-size:11px;line-height:1.7;background:var(--dsw-alias-bg-layer-2,#2c2c2e);color:var(--dsw-alias-label-secondary,#cfd3d6);max-width:100%;overflow-wrap:anywhere}
.dsap-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dsap-empty{font-size:12px;line-height:1.6;color:var(--dsw-alias-label-tertiary,#adb2b8);border:1px dashed var(--dsw-alias-border-l2,#ffffff1f);border-radius:10px;padding:14px;text-align:center}
.dsap-result{font-size:12px;line-height:1.5;word-break:break-word}
.dsap-probe{display:flex;align-items:flex-start;gap:5px}
.dsap-probe-icon{flex:0 0 auto;font-weight:700;line-height:1.5}
.dsap-toolbar{display:flex;align-items:center;gap:8px 12px;flex-wrap:wrap;border:1px solid var(--dsw-alias-border-l1,#ffffff0f);background:var(--dsw-alias-bg-layer-1,#232324);border-radius:10px;padding:9px 12px;min-width:0}
.dsap-toolbar-copy{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 240px}
.dsap-toolbar-title{font-size:12px;font-weight:600;line-height:18px}
.dsap-toolbar-hint{font-size:11px;line-height:1.5;color:var(--dsw-alias-label-tertiary,#adb2b8)}
.dsap-toolbar-ctrl{display:flex;align-items:center;gap:6px;flex-wrap:wrap;flex:0 1 auto;min-width:0}
.dsap-toolbar-ctrl .dsap-select{max-width:230px}
.dsap-runline{flex:1 1 100%;font-size:11px;line-height:1.5;color:var(--dsw-alias-label-secondary,#cfd3d6);min-width:0}
.dsap-runline--err{color:var(--dsw-alias-state-error-primary,#f25a5a)}
.dsap-set{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;padding:10px 0;border-top:1px solid var(--dsw-alias-border-l1,#ffffff0f)}
.dsap-set:first-of-type{border-top:0;padding-top:0}
.dsap-set:last-of-type{padding-bottom:0}
.dsap-set-copy{display:flex;flex-direction:column;gap:3px;min-width:0;flex:1 1 220px}
.dsap-set-title{font-size:13px;font-weight:600;line-height:20px}
.dsap-set-ctrl{display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:0 0 auto}
.dsap-set-ctrl .dsap-select{max-width:240px}
.dsap-num{width:96px}
.dsap-card .t{color:var(--dsw-alias-label-tertiary,#adb2b8)}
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

    function formatPrice(value) {
      const n = typeof value === 'number' && Number.isFinite(value) ? value : 0
      if (n >= 0.1) return n.toFixed(2)
      return String(Number(n.toFixed(3)))
    }

    function formatTime(ts) {
      if (!ts) return ''
      try { return new Date(ts).toLocaleString() } catch { return '' }
    }

    /**
     * Concise localized summary for an error string. Host-side summaries are
     * already Chinese and pass through; raw English errors (older state files,
     * upstream messages) are classified by status / keywords.
     */
    function friendlyErrorText(raw, status, t) {
      const message = typeof raw === 'string' ? raw : ''
      if (message === '') return ''
      if (/[\u3400-\u9fff]/u.test(message)) return message
      const lower = message.toLowerCase()
      const st = Number(status) || Number(/^(\d{3})\b/.exec(message)?.[1] ?? 0) || 0
      if (st === 401 || st === 403 || /invalid[^.]{0,16}api.?key|unauthori[sz]ed|authentication failed|forbidden|incorrect api key/.test(lower)) return t('err.auth')
      if (st === 402 || /quota|insufficient[ _-]?funds?|out of credits|credit balance/.test(lower)) return t('err.quota')
      if (st === 429 || /rate.?limit|too many requests|throttl/.test(lower)) return t('err.rate')
      if (st === 413 || /context[ _-]?(window|length)|maximum context|too many tokens/.test(lower)) return t('err.context')
      if (/reasoning_effort|reasoning effort/.test(lower)) return t('err.effort')
      if (st === 404) return t('err.model')
      if (st === 408 || /timed?\s*out|timeout|aborted/.test(lower)) return t('err.timeout')
      if (/stream.?closed|empty response|unexpected end|connection reset|econnreset|socket hang up|epipe/.test(lower)) return t('err.interrupted')
      if (/fetch failed|econnrefused|enotfound|getaddrinfo|network|dns/.test(lower)) return t('err.network')
      if (st >= 500 || /internal server|bad gateway|service unavailable|gateway timeout/.test(lower)) return t('err.server')
      if (st === 400 || st === 422 || /invalid request|bad request/.test(lower)) return t('err.badRequest')
      if (/non-json|unexpected token|invalid json/.test(lower)) return t('err.parse')
      return t('err.unknown')
    }

    /** Render a probe result ({ ok, status, error, latencyMs, models? }) as localized card text. */
    function describeProbeResult(result, t) {
      if (!result) return null
      if (result.ok) {
        const count = Array.isArray(result.models) ? result.models.length : (typeof result.modelCount === 'number' ? result.modelCount : null)
        const via = result.model && result.accountName ? ' · ' + t('probe.viaAccount') + ' ' + result.accountName : ''
        return {
          ok: true,
          text: t('probe.resultOk') + ' · ' + (result.latencyMs ?? 0) + ' ms' + (count !== null ? ' · ' + count + ' ' + t('probe.modelsFound') : '') + via,
        }
      }
      return { ok: false, text: t('probe.resultFail') + '：' + friendlyErrorText(result.error, result.status, t) }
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
        width: size, height: size, viewBox: '0 0 36 36', role: 'img', 'aria-hidden': 'true',
        style: { display: 'block', opacity: props?.active === false ? 0.75 : 1 },
      },
        // Claude-style radial grid: 16 rounded rays with alternating reach.
        h('path', {
          d: 'M19.4 18L31.8 18M19.29 18.54L27.24 21.83M18.99 18.99L26.91 26.91M18.54 19.29L21.37 26.13M18 19.4L18 31.8M17.46 19.29L14.02 27.61M17.01 18.99L8.81 27.19M16.71 18.54L9.5 21.52M16.6 18L4.2 18M16.71 17.46L8.76 14.17M17.01 17.01L9.09 9.09M17.46 16.71L14.63 9.87M18 16.6L18 4.2M18.54 16.71L21.98 8.39M18.99 17.01L27.19 8.81M19.29 17.46L26.5 14.48',
          fill: 'none', stroke: '#d97757', strokeWidth: 2.4, strokeLinecap: 'round',
        }),
      )
    }

    /* ------------------------------------------------------------ account */

    function AccountRow(props) {
      const { account, index, current, t, busy, onProbe, onReset, onResetUsage, onToggle, onRemove, confirming,
        edit, editMode, onStartEdit, onCancelEdit, onChangeEdit, onSaveEdit, probeResult, batchProbe,
        onDragStart, onDragOver, onDrop, dragOver } = props
      const usage = account.usage || {}
      const health = account.health || {}
      const totalInput = (usage.inputTokens || 0) + (usage.cacheReadTokens || 0) + (usage.cacheWriteTokens || 0)
      const hasTopUp = account.creditTopUp !== null && account.creditTopUp !== undefined
      const remaining = typeof account.remainingCredits === 'number' ? account.remainingCredits : null
      const shownProbe = probeResult || describeProbeResult(batchProbe, t)

      return h('div', {
        className: 'dsap-account' + (current ? ' dsap-account--current' : '') + (editMode ? ' dsap-account--edit' : '') + (dragOver ? ' dsap-account--over' : ''),
        onDragOver: (e) => { if (e && e.preventDefault) e.preventDefault(); if (onDragOver) onDragOver(account.id) },
        onDrop: (e) => { if (e && e.preventDefault) e.preventDefault(); if (onDrop) onDrop(account.id) },
      },
        h('div', { className: 'dsap-account-main' },
          h('div', { className: 'dsap-account-ident' },
            h('span', {
              className: 'dsap-handle',
              title: t('account.drag'),
              draggable: true,
              onDragStart: (e) => { if (onDragStart) onDragStart(e, account.id) },
              onDragEnd: () => { if (onDragOver) onDragOver('') },
            }, '⋮⋮'),
            h('div', { className: 'dsap-account-text' },
              h('div', { className: 'dsap-account-name-line' },
                h('span', { className: 'dsap-order', title: t('accounts.order') }, String((typeof index === 'number' ? index : 0) + 1)),
                h('span', { className: 'dsap-name' }, account.name),
                h('span', { className: badgeClassOf(account) }, statusTextOf(account, t)),
                current ? h('span', { className: 'dsap-current' }, t('accounts.current')) : null,
              ),
              h('div', { className: 'dsap-key' }, account.keyHint || '—'),
              h('div', { className: 'dsap-meta' },
                t('account.requests') + ' ' + (usage.requests || 0) + ' · ' +
                t('account.tokens') + ' ' + formatTokens(totalInput) + ' in / ' + formatTokens(usage.outputTokens || 0) + ' out · ',
                h('span', { style: { whiteSpace: 'nowrap' } }, t('account.used') + ' ' + formatCredits(usage.estimatedCredits) + ' credits'),
              ),
            ),
          ),
          h('div', { className: 'dsap-credits' },
            h('div', { className: 'dsap-credits-num' + (remaining !== null && remaining <= 0 ? ' dsap-credits-num--low' : '') },
              remaining !== null ? formatCredits(remaining) : '—'),
            h('div', { className: 'dsap-credits-label' },
              hasTopUp ? (t('accounts.remainingShort') + ' · credits') : t('accounts.noTopUp')),
            h('div', { className: 'dsap-credits-sub' },
              (hasTopUp ? t('accounts.topUpShort') + ' ' + formatCredits(account.creditTopUp) + ' · ' : '') +
              t('accounts.usedShort') + ' ' + formatCredits(usage.estimatedCredits)),
          ),
        ),
        health.lastError ? h('div', { className: 'dsap-error' }, t('account.lastError') + '：' + friendlyErrorText(health.lastError, 0, t)) : null,
        health.lastCheckAt ? h('div', { className: 'dsap-hint' },
          t('account.checked') + ' ' + formatTime(health.lastCheckAt) + (health.lastLatencyMs !== null && health.lastLatencyMs !== undefined ? ' · ' + t('probe.latency') + ' ' + health.lastLatencyMs + ' ms' : ''),
        ) : null,
        shownProbe
          ? h('div', { className: 'dsap-result dsap-probe ' + (shownProbe.ok ? 'dsap-ok' : 'dsap-error') },
              h('span', { className: 'dsap-probe-icon' }, shownProbe.ok ? '✓' : '✗'),
              h('span', null, shownProbe.text))
          : null,
        h('div', { className: 'dsap-account-foot' },
          h('div', { className: 'dsap-actions' },
            h('button', { className: 'dsap-btn dsap-btn--primary dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: () => onProbe(account.id) },
              busy === ('probe:' + account.id) ? t('account.testing') : t('account.test')),
            h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: () => (editMode ? onCancelEdit() : onStartEdit(account)) },
              editMode ? t('account.editCancel') : t('account.edit')),
            h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: () => onToggle(account) }, account.enabled ? t('account.disable') : t('account.enable')),
            h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: () => onReset(account.id) }, t('account.reset')),
            h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: () => onResetUsage(account.id) }, t('account.resetUsage')),
            h('button', { className: 'dsap-btn dsap-btn--small ' + (confirming ? 'dsap-btn--confirm' : 'dsap-btn--danger'), type: 'button', disabled: Boolean(busy), onClick: () => onRemove(account.id) },
              confirming ? t('account.removeConfirm') : t('account.remove')),
          ),
        ),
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
      const [tab, setTab] = React.useState('accounts')
      const [status, setStatus] = React.useState(null)
      const [error, setError] = React.useState('')
      const [notice, setNotice] = React.useState('')
      const [loaded, setLoaded] = React.useState(false)
      const [busy, setBusy] = React.useState('')
      const [, setTick] = React.useState(0)
      const [confirmId, setConfirmId] = React.useState('')
      const [form, setForm] = React.useState({ name: '', apiKey: '', topUp: '' })
      const [cooldown, setCooldown] = React.useState('30')
      const [contextK, setContextK] = React.useState(String(DEFAULT_CONTEXT_K))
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
          setError(t('error.load') + ((e && e.message) ? e.message : String(e)))
          setLoaded(true)
        }
      }, [t])

      React.useEffect(() => {
        let disposed = false
        refresh()
        const poll = setInterval(() => { if (!disposed) refresh() }, 20000)
        const ticker = setInterval(() => { if (!disposed) setTick((v) => (v + 1) % 100000) }, 1000)
        return () => { disposed = true; clearInterval(poll); clearInterval(ticker) }
      }, [refresh])

      const models = (status && status.models) || EMPTY
      const accounts = (status && status.accounts) || EMPTY
      const settings = (status && status.settings) || { strategy: 'fill-first', defaultEffort: 'auto', quotaCooldownMinutes: 30, contextWindowK: DEFAULT_CONTEXT_K }
      const batch = (status && status.probe) || null
      const batchRunning = Boolean(batch && batch.running)
      const activeAccount = accounts.find((a) => a.id === (status && status.activeAccountId)) || null

      React.useEffect(() => {
        if (!batchRunning) return undefined
        const fast = setInterval(() => { refresh() }, 2000)
        return () => clearInterval(fast)
      }, [batchRunning, refresh])

      React.useEffect(() => {
        setCooldown(String(settings.quotaCooldownMinutes ?? 30))
      }, [settings.quotaCooldownMinutes])

      React.useEffect(() => {
        setContextK(String(settings.contextWindowK ?? DEFAULT_CONTEXT_K))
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
            setError(t('error.action') + (response.error || ''))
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
          const checkText = describeProbeResult(check, t)
          if (checkText) {
            setProbe('add', checkText)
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
        if (result) setProbe('acct:' + id, describeProbeResult(result, t))
      }

      const importCredential = async () => {
        setNotice('')
        const response = await runAction('importCredential', { action: 'importCredential' })
        const result = response && response.result
        if (!result) return
        if (result.imported === false) { setNotice(t('accounts.importExisting')); return }
        const check = result.probe
        const checkText = describeProbeResult(check, t)
        setNotice(t('accounts.importDone') + (checkText ? ' · ' + checkText.text : ''))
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
        if (result) setProbe('model:' + (result.model || probeModel), describeProbeResult(result, t))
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
        // Drop older per-card results for the targets being re-checked so the
        // fresh batch result is what the cards show.
        setProbes((prev) => {
          const next = {}
          for (const [key, value] of Object.entries(prev)) {
            if (action === 'probeAll' && key.startsWith('acct:')) continue
            if (action === 'probeAllModels' && key.startsWith('model:')) continue
            next[key] = value
          }
          return next
        })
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

      const setRow = (key, title, desc, control) => h('div', { className: 'dsap-set', key },
        h('div', { className: 'dsap-set-copy' },
          h('div', { className: 'dsap-set-title' }, title),
          desc ? h('div', { className: 'dsap-hint' }, desc) : null,
        ),
        h('div', { className: 'dsap-set-ctrl' }, control),
      )

      /** Progress / finish line for the last background probe run of one kind (accounts | models). */
      const batchLine = (kind) => {
        if (!batch || batch.kind !== kind) return null
        if (batch.running) {
          return h('div', { className: 'dsap-runline' }, fillVars(t('probe.batchRunning'), { d: batch.done, t: batch.total }))
        }
        if (batch.error) {
          return h('div', { className: 'dsap-runline dsap-runline--err' }, t('probe.batchError') + friendlyErrorText(batch.error, 0, t))
        }
        return h('div', { className: 'dsap-runline' }, fillVars(t('probe.batchDone'), { n: batch.total }))
      }

      /* -------- accounts tab -------- */

      const accountsPanel = h('div', { className: 'dsap-panel' },
        h('section', { className: 'dsap-toolbar', role: 'region', 'aria-label': t('probe.accountsTitle') },
          h('div', { className: 'dsap-toolbar-copy' },
            h('div', { className: 'dsap-toolbar-title' }, t('probe.accountsTitle')),
            h('div', { className: 'dsap-toolbar-hint' }, t('probe.accountsHint')),
          ),
          h('div', { className: 'dsap-toolbar-ctrl' },
            h('button', {
              className: 'dsap-btn dsap-btn--small dsap-btn--primary',
              type: 'button',
              disabled: Boolean(busy) || batchRunning || accounts.length === 0,
              onClick: () => startBatchProbe('probeAll'),
            }, t('probe.batch')),
          ),
          batchLine('accounts'),
        ),
        h('section', { className: 'dsap-card' },
          h('div', { className: 'dsap-card-head' },
            h('div', { className: 'dsap-card-title' }, t('accounts.title') + ' · ' + accounts.length),
            h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: revealKeysToggle },
              showKeys ? t('accounts.hideKeys') : t('accounts.showKeys')),
          ),
          h('div', { className: 'dsap-hint' }, t('accounts.hint')),
          accounts.length === 0
            ? h('div', { className: 'dsap-empty' }, t('accounts.empty'))
            : h('div', { className: 'dsap-list' }, accounts.map((account, index) => h(AccountRow, {
                key: account.id,
                index,
                current: Boolean(activeAccount && activeAccount.id === account.id),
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
                batchProbe: batch && batch.kind === 'accounts' && Array.isArray(batch.results)
                  ? batch.results.find((r) => r && r.accountId === account.id && !r.model) || null
                  : null,
                onDragStart,
                onDragOver: onDragOverAccount,
                onDrop: onDropAccount,
                dragOver: dragId !== '' && dragOverId === account.id && dragId !== account.id,
              }))),
          showKeys && reveal && Array.isArray(reveal.keys)
            ? h('div', { className: 'dsap-chips' },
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
          h('div', { className: 'dsap-card-title' }, t('add.title')),
          h('form', { className: 'dsap-form', onSubmit: submitAdd },
            h('input', { className: 'dsap-input', type: 'text', placeholder: t('form.name'), value: form.name, onChange: (e) => setForm(Object.assign({}, form, { name: e.target.value })) }),
            h('input', { className: 'dsap-input', type: 'password', placeholder: t('form.key'), autoComplete: 'off', value: form.apiKey, onChange: (e) => setForm(Object.assign({}, form, { apiKey: e.target.value })) }),
            h('input', { className: 'dsap-input', type: 'number', min: 0, step: 'any', placeholder: t('form.topUp'), value: form.topUp, onChange: (e) => setForm(Object.assign({}, form, { topUp: e.target.value })) }),
            h('button', { className: 'dsap-btn dsap-btn--primary', type: 'submit', disabled: Boolean(busy) }, busy === 'add' ? t('form.adding') : t('form.add')),
          ),
          probes.add ? h('div', { className: 'dsap-result ' + (probes.add.ok ? 'dsap-ok' : 'dsap-error') }, probes.add.text) : null,
          status && status.dshCredential && status.dshCredential.configured
            ? h('div', { className: 'dsap-row' },
                h('span', { className: 'dsap-hint' }, t('accounts.importHint')),
                h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: importCredential }, busy === 'importCredential' ? t('accounts.importing') : t('accounts.import')),
              )
            : null,
        ),

        h('section', { className: 'dsap-card' },
          h('div', { className: 'dsap-card-title' }, t('accounts.bulkTitle')),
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
            h('button', { className: 'dsap-btn dsap-btn--primary', type: 'submit', disabled: Boolean(busy) || bulkText.trim() === '' },
              busy === 'addBulk' ? t('accounts.bulkImporting') : t('accounts.bulkAdd')),
          ),
        ),
      )

      /* -------- models tab -------- */

      const modelsPanel = h('div', { className: 'dsap-panel' },
        h('section', { className: 'dsap-toolbar', role: 'region', 'aria-label': t('probe.modelsTitle') },
          h('div', { className: 'dsap-toolbar-copy' },
            h('div', { className: 'dsap-toolbar-title' }, t('probe.modelsTitle')),
            h('div', { className: 'dsap-toolbar-hint' }, t('probe.modelsHint')),
          ),
          h('div', { className: 'dsap-toolbar-ctrl' },
            h('select', {
              className: 'dsap-select',
              value: probeModel,
              disabled: Boolean(busy) || models.length === 0,
              'aria-label': t('probe.model'),
              onChange: (e) => setProbeModel(e.target.value),
            }, models.map((m) => h('option', { key: m.id, value: m.id }, m.name + ' (' + m.id + ')'))),
            h('button', {
              className: 'dsap-btn dsap-btn--small dsap-btn--primary',
              type: 'button',
              disabled: Boolean(busy) || batchRunning || !probeModel,
              onClick: probeSelectedModel,
            }, busy === 'probeModel' ? t('account.testing') : t('probe.run')),
            h('button', {
              className: 'dsap-btn dsap-btn--small',
              type: 'button',
              disabled: Boolean(busy) || batchRunning || models.length === 0,
              onClick: () => startBatchProbe('probeAllModels'),
            }, t('probe.batchModels')),
          ),
          batchLine('models'),
        ),
        h('section', { className: 'dsap-card' },
          h('div', { className: 'dsap-card-head' },
            h('div', { className: 'dsap-card-title' }, t('models.title') + (models.length > 0 ? ' · ' + models.length : '')),
            h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: refreshModels }, busy === 'refresh' ? t('models.refreshing') : t('models.refresh')),
          ),
          h('div', { className: 'dsap-hint' }, t('models.hint')),
          h('div', { className: 'dsap-hint' }, t('models.priceHint')),
          models.length === 0
            ? h('div', { className: 'dsap-empty' }, t('models.empty'))
            : h('div', { className: 'dsap-list' }, models.map((m) => {
                const p = m.price || null
                const batchModel = batch && batch.kind === 'models' && Array.isArray(batch.results)
                  ? batch.results.find((r) => r && r.model === m.id) || null
                  : null
                const modelProbe = probes['model:' + m.id] || describeProbeResult(batchModel, t)
                return h('div', { key: m.id, className: 'dsap-model' },
                  h('div', { className: 'dsap-model-main' },
                    h('div', { className: 'dsap-model-name' }, m.name),
                    h('div', { className: 'dsap-model-id' }, m.id),
                    modelProbe
                      ? h('div', { className: 'dsap-result dsap-probe ' + (modelProbe.ok ? 'dsap-ok' : 'dsap-error') },
                          h('span', { className: 'dsap-probe-icon' }, modelProbe.ok ? '✓' : '✗'),
                          h('span', null, modelProbe.text))
                      : null,
                  ),
                  h('div', { className: 'dsap-model-side' },
                    h('div', { className: 'dsap-tags' },
                      m.contextWindow ? h('span', { className: 'dsap-tag', title: t('models.context') + ' ' + m.contextWindow + ' tokens' }, t('models.context') + ' ' + formatTokens(m.contextWindow)) : null,
                      m.maxTokens ? h('span', { className: 'dsap-tag', title: t('models.maxOut') }, t('models.maxOut') + ' ' + formatTokens(m.maxTokens)) : null,
                    ),
                    p ? h('div', { className: 'dsap-price' },
                      t('models.input') + ' ' + formatPrice(p.input) + ' · ' +
                      t('models.cached') + ' ' + formatPrice(p.cachedInput) + ' · ' +
                      t('models.output') + ' ' + formatPrice(p.output) + ' ' + t('models.perM'),
                    ) : null,
                  ),
                )
              })),
          status && status.lastRefreshAt ? h('div', { className: 'dsap-hint' }, t('models.lastRefresh') + '：' + formatTime(status.lastRefreshAt)) : null,
          status && status.lastRefreshError ? h('div', { className: 'dsap-error' }, t('models.error') + status.lastRefreshError) : null,
        ),
      )

      /* -------- settings tab -------- */

      const settingsPanel = h('div', { className: 'dsap-panel' },
        h('section', { className: 'dsap-card' },
          h('div', { className: 'dsap-card-title' }, t('settings.title')),
          setRow('strategy', t('settings.strategy'), t('settings.strategy.' + settings.strategy),
            h('select', {
              className: 'dsap-select',
              value: settings.strategy,
              disabled: Boolean(busy),
              onChange: (e) => { setNotice(''); saveSettings({ strategy: e.target.value }, 'strategy') },
            },
              h('option', { value: 'fill-first' }, t('settings.strategy.fill-first.short')),
              h('option', { value: 'round-robin' }, t('settings.strategy.round-robin.short')),
              h('option', { value: 'least-used' }, t('settings.strategy.least-used.short')),
            ),
          ),
          setRow('effort', t('settings.defaultEffort'), t('settings.effortHint'),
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
          setRow('cooldown', t('settings.quotaCooldown'), t('settings.quotaCooldownHint'),
            [
              h('input', {
                key: 'input',
                className: 'dsap-input dsap-num',
                type: 'number',
                min: 1,
                step: 1,
                value: cooldown,
                disabled: Boolean(busy),
                onChange: (e) => setCooldown(e.target.value),
              }),
              h('button', {
                key: 'save',
                className: 'dsap-btn dsap-btn--small',
                type: 'button',
                disabled: Boolean(busy),
                onClick: () => {
                  const value = Number(cooldown)
                  if (!Number.isFinite(value) || value <= 0) { setError(t('settings.invalidCooldown')); return }
                  saveSettings({ quotaCooldownMinutes: value }, 'settings')
                },
              }, t('settings.save')),
            ],
          ),
          setRow('context', t('settings.contextWindow'), t('settings.contextWindowHint'),
            [
              h('input', {
                key: 'input',
                className: 'dsap-input dsap-num',
                type: 'number',
                min: 1,
                max: 4096,
                step: 1,
                value: contextK,
                disabled: Boolean(busy),
                onChange: (e) => setContextK(e.target.value),
              }),
              h('button', {
                key: 'save',
                className: 'dsap-btn dsap-btn--small',
                type: 'button',
                disabled: Boolean(busy),
                onClick: () => {
                  const value = Number(contextK)
                  if (!Number.isFinite(value) || value <= 0) { setError(t('settings.invalidContext')); return }
                  saveSettings({ contextWindowK: value }, 'context')
                },
              }, t('settings.saveContext')),
            ],
          ),
        ),
        h('div', { className: 'dsap-notice' }, t('banner.usage'), h('br'), t('banner.storage')),
      )

      const content = tab === 'models' ? modelsPanel
        : tab === 'settings' ? settingsPanel
        : accountsPanel

      return h('div', { className: 'dsap-page' },
        h('div', { className: 'dsap-header' },
          h('div', null,
            h('div', { className: 'dsap-title' }, t('title')),
            h('div', { className: 'dsap-sub' }, t('subtitle')),
          ),
          h('div', { className: 'dsap-head-right' },
            activeAccount ? h('span', { className: 'dsap-current-pill', title: activeAccount.name }, t('accounts.currentPill'), h('b', null, activeAccount.name)) : null,
            h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: () => { setNotice(''); refresh() } }, t('reload')),
          ),
        ),
        h('div', { className: 'dsap-tabs', role: 'tablist' },
          TABS.map((item) => h('button', {
            key: item.id,
            type: 'button',
            role: 'tab',
            'aria-selected': tab === item.id ? 'true' : 'false',
            className: 'dsap-tab' + (tab === item.id ? ' dsap-tab--active' : ''),
            onClick: () => { setNotice(''); setError(''); setTab(item.id) },
          }, t(item.label))),
        ),
        error ? h('div', { className: 'dsap-error' }, error) : null,
        notice ? h('div', { className: 'dsap-ok' }, notice) : null,
        content,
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
