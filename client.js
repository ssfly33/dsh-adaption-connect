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
        'tab.proxy': '代理',
        'accounts.title': '账号池',
        'accounts.empty': '还没有账号。在下面填写一个 Adaption API Key 即可开始使用。',
        'accounts.importHint': 'DSH 凭据里已保存 ADAPTIONLABS_API_KEY：',
        'accounts.import': '从 DSH 凭据导入',
        'accounts.importing': '导入中…',
        'accounts.importDone': '已从 DSH 凭据导入账号',
        'accounts.importExisting': '该 DSH 凭据已在账号池中',
        'accounts.hint': '新会话和子智能体会自动分配到最久未使用的可用 Key；在“顺序”模式下，同一会话的同一模型会沿用已分配账号，直到额度用尽、限流或出错才换下一个。带“当前使用”标记的是下一个请求会用的账号。拖动左侧把手可调整顺序。',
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
        'settings.strategy.round-robin': '同一会话内，首个请求按 LRU 选号，之后每个成功后切换到下一个账号',
        'settings.strategy.fill-first': '同一会话内沿用已分配账号，用尽或失败后换下一个',
        'settings.lruHint': '新会话、子智能体，以及会话内切换模型后的首次请求，都会自动分配到最久未使用的可用 Key（内置 LRU，始终开启）。',
        'settings.strategy.fill-first.short': '顺序（fill-first）',
        'settings.strategy.round-robin.short': '轮询（round-robin）',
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
        'settings.smooth': '平滑请求（限流保护，可选）',
        'settings.smoothHint': '默认关闭。开启后限制同时在途的流式请求数，并让相邻请求的启动至少间隔指定毫秒，降低突发请求触发限流的概率。',
        'settings.smoothOn': '已开启',
        'settings.smoothOff': '已关闭',
        'settings.maxConcurrent': '最大并发请求数',
        'settings.maxConcurrentHint': '仅在开启平滑请求时生效，范围 1–8。',
        'settings.minInterval': '请求最小间隔（毫秒）',
        'settings.minIntervalHint': '仅在开启平滑请求时生效：相邻两次上游请求启动的最小间隔，范围 0–5000。',
        'settings.invalidConcurrency': '最大并发数必须是不小于 1 的整数',
        'settings.invalidInterval': '请求间隔必须是不小于 0 的数字（毫秒）',
        'sharedLimit.banner': '检测到多个账号在短时间内同时被限流（疑似 IP / 共享限流）：已暂停轮换尝试，约 {s} 秒后自动恢复。',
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
        'accounts.bulkEmpty': '没有可导入的 Key（每行一个）',
        'accounts.showKeys': '显示完整 Key',
        'accounts.hideKeys': '隐藏完整 Key',
        'probe.batch': '检测全部账号',
        'probe.batchRunning': '检测中（{d}/{t}）…',
        'probe.batchModels': '检测全部模型',
        'probe.batchDone': '上次检测完成，共 {n} 个目标',
        'probe.batchError': '检测失败：',
        'proxy.title': '代理节点池',
        'proxy.hint': '订阅按 sing-box 格式拉取，只保留节点（规则、分组、DNS 全部丢弃）。每个活跃 API Key 使用一个节点：优先绑定最快的空闲可用节点，节点失效时才换绑。',
        'proxy.alert': '节点不足',
        'proxy.healthy': '可用节点数量足够',
        'proxy.usableNodes': '可用节点',
        'proxy.activeApis': '活跃 API',
        'proxy.missing': '缺少',
        'proxy.subscription': '订阅',
        'proxy.subscriptionPlaceholder': '订阅链接（sing-box 格式，https://…）',
        'proxy.subscriptionSaved': '已保存订阅：',
        'proxy.subscriptionUnset': '尚未设置订阅链接',
        'proxy.save': '保存',
        'proxy.saveAndFetch': '保存并拉取',
        'proxy.fetch': '重新拉取',
        'proxy.fetching': '拉取中…',
        'proxy.fetchedAt': '拉取时间',
        'proxy.nodeCount': '节点数',
        'proxy.checkInterval': '定时检测间隔（分钟）',
        'proxy.core': '代理内核（sing-box）',
        'proxy.coreStatus': '状态',
        'proxy.coreNotInstalled': '未安装',
        'proxy.coreStopped': '已停止',
        'proxy.coreStarting': '启动中',
        'proxy.coreRunning': '运行中',
        'proxy.coreError': '错误',
        'proxy.install': '安装内核',
        'proxy.installing': '安装中…',
        'proxy.start': '启动',
        'proxy.stop': '停止',
        'proxy.restart': '重启',
        'proxy.enabled': '启用代理',
        'proxy.nodes': '节点（按订阅原顺序；停用或无效的排在最后）',
        'proxy.test': '测速',
        'proxy.testing': '测速中',
        'proxy.enableAll': '全部启用',
        'proxy.disableAll': '全部停用',
        'proxy.noNodes': '还没有节点，先保存订阅并拉取。',
        'proxy.nodeName': '节点',
        'proxy.nodeType': '类型',
        'proxy.nodeLatency': '延迟',
        'proxy.nodeStatus': '状态',
        'proxy.nodeUsable': '可用',
        'proxy.nodeInvalid': '无效',
        'proxy.nodeUntested': '未测',
        'proxy.assignments': '活跃 API 绑定',
        'proxy.direct': '直连（无可用节点）',
        'proxy.noAssignments': '没有活跃的 API Key。',
        'proxy.corePath': '自定义 sing-box 路径（可选）',
        'proxy.installHint': '首次启用需要下载 sing-box（约 30 MB）到本机插件数据目录；下载失败时可把内核路径指到本机已有的 sing-box。',
        'proxy.lastCheck': '上次检测',
        'proxy.saveSettings': '保存设置',
        'proxy.fetchDone': '拉取完成：{n} 个节点',
        'proxy.tlsRepaired': '已自动修正 {n} 个 vmess 节点的 TLS 标记（订阅标为 TLS，但服务器实际是明文 ws）',
        'proxy.searchPlaceholder': '搜索节点名称或类型…',
        'proxy.filter.all': '全部',
        'proxy.filter.enabled': '已启用',
        'proxy.filter.usable': '可用',
        'proxy.filter.failed': '失败',
        'proxy.filter.untested': '未测',
        'proxy.filter.disabled': '已停用',
        'proxy.selected': '已选',
        'proxy.enableSelected': '启用所选',
        'proxy.disableSelected': '停用所选',
        'proxy.selectAll': '全选可见',
        'proxy.clearSelection': '清空选择',
        'proxy.selectHint': '点击行选择；Shift 连选，Ctrl/⌘ 多选；在列表内拖动可框选。',
        'proxy.enableNode': '启用该节点',
        'proxy.selectionDone': '已更新 {n} 个节点',
        'proxy.applying': '应用中…',
        'proxy.noMatch': '没有匹配的节点。',
        'accounts.inUse': '使用中',
        'accounts.inUseSummary': '正在使用 {used} / {total} 个 API',
        'proxy.nodeAutoDisabled': '已停用（失效）',
        'proxy.deleteSelected': '删除所选',
        'proxy.deleteSelectedConfirm': '确认删除所选？',
        'proxy.deleteDone': '已删除 {n} 个节点（重新订阅不会拉回）',
        'proxy.deletedTitle': '已删除节点',
        'proxy.deletedHint': '删除按节点指纹持久生效：重新订阅时相同节点会被自动跳过；需要时可在此恢复（恢复后为停用状态，需手动启用）。',
        'proxy.deletedEmpty': '没有已删除的节点',
        'proxy.restore': '恢复',
        'proxy.restoreAll': '全部恢复',
        'proxy.restoreDone': '已恢复 {n} 个节点',
        'proxy.testAllTitle': '测试所有节点（含未启用）',
        'proxy.inUse': '使用中',
        'proxy.assignmentsInUse': '正在使用 {n}',
        'proxy.noticeDismiss': '知道了',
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
        'tab.proxy': 'Proxy',
        'accounts.title': 'Accounts',
        'accounts.empty': 'No accounts yet. Add an Adaption API key below to get started.',
        'accounts.importHint': 'DSH credentials already hold ADAPTIONLABS_API_KEY: ',
        'accounts.import': 'Import from DSH credentials',
        'accounts.importing': 'Importing…',
        'accounts.importDone': 'Imported the account from DSH credentials',
        'accounts.importExisting': 'That DSH credential is already in the pool',
        'accounts.hint': 'New sessions and subagents are automatically placed on the least-recently-used ready key. In fill-first mode the same model in a session keeps its assigned account until quota runs out, it is rate limited, or it fails. The "In use" badge marks the account the next request will use. Drag the handle at the left to change the pool order.',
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
        'settings.strategy.round-robin': 'Inside a session, the first request uses the LRU placement, then each success advances to the next account',
        'settings.strategy.fill-first': 'Inside a session, keep the assigned account until it fails or runs out',
        'settings.lruHint': 'New sessions, subagents, and the first request after switching models in a session are automatically placed on the least-recently-used ready key (built-in LRU, always on).',
        'settings.strategy.fill-first.short': 'Fill-first (default)',
        'settings.strategy.round-robin.short': 'Round-robin',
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
        'settings.smooth': 'Smooth requests (rate-limit protection, optional)',
        'settings.smoothHint': 'Off by default. When on, caps concurrent streaming requests and spaces request starts by the given interval to reduce burst-triggered rate limits.',
        'settings.smoothOn': 'On',
        'settings.smoothOff': 'Off',
        'settings.maxConcurrent': 'Max concurrent requests',
        'settings.maxConcurrentHint': 'Only used while smooth requests is on; range 1–8.',
        'settings.minInterval': 'Minimum request interval (ms)',
        'settings.minIntervalHint': 'Only used while smooth requests is on: minimum gap between consecutive upstream request starts; range 0–5000.',
        'settings.invalidConcurrency': 'Max concurrent must be an integer of at least 1',
        'settings.invalidInterval': 'Request interval must be a number of milliseconds, at least 0',
        'sharedLimit.banner': 'Several accounts were rate limited at once (likely IP / shared limit): rotation paused, auto-recovering in about {s}s.',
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
        'accounts.bulkEmpty': 'No keys to import (one per line)',
        'accounts.showKeys': 'Show full keys',
        'accounts.hideKeys': 'Hide full keys',
        'probe.batch': 'Test all accounts',
        'probe.batchRunning': 'Checking… ({d}/{t})',
        'probe.batchModels': 'Test all models',
        'probe.batchDone': 'Last check finished: {n} targets',
        'probe.batchError': 'Check failed: ',
        'proxy.title': 'Proxy node pool',
        'proxy.hint': 'The subscription is fetched as sing-box JSON and cleaned down to its nodes (rules, groups and DNS are dropped). Each active API key uses one node: the fastest free usable node at binding time, rebound only when its node is lost.',
        'proxy.alert': 'Not enough usable nodes',
        'proxy.healthy': 'Enough usable nodes',
        'proxy.usableNodes': 'usable nodes',
        'proxy.activeApis': 'active APIs',
        'proxy.missing': 'missing',
        'proxy.subscription': 'Subscription',
        'proxy.subscriptionPlaceholder': 'Subscription URL (sing-box format, https://…)',
        'proxy.subscriptionSaved': 'Saved subscription: ',
        'proxy.subscriptionUnset': 'No subscription URL yet',
        'proxy.save': 'Save',
        'proxy.saveAndFetch': 'Save & fetch',
        'proxy.fetch': 'Fetch again',
        'proxy.fetching': 'Fetching…',
        'proxy.fetchedAt': 'Fetched',
        'proxy.nodeCount': 'Nodes',
        'proxy.checkInterval': 'Check interval (minutes)',
        'proxy.core': 'Proxy core (sing-box)',
        'proxy.coreStatus': 'Status',
        'proxy.coreNotInstalled': 'Not installed',
        'proxy.coreStopped': 'Stopped',
        'proxy.coreStarting': 'Starting',
        'proxy.coreRunning': 'Running',
        'proxy.coreError': 'Error',
        'proxy.install': 'Install core',
        'proxy.installing': 'Installing…',
        'proxy.start': 'Start',
        'proxy.stop': 'Stop',
        'proxy.restart': 'Restart',
        'proxy.enabled': 'Enable proxy',
        'proxy.nodes': 'Nodes (subscription order; disabled or invalid ones last)',
        'proxy.test': 'Test speeds',
        'proxy.testing': 'Testing',
        'proxy.enableAll': 'Enable all',
        'proxy.disableAll': 'Disable all',
        'proxy.noNodes': 'No nodes yet — save a subscription and fetch it.',
        'proxy.nodeName': 'Node',
        'proxy.nodeType': 'Type',
        'proxy.nodeLatency': 'Latency',
        'proxy.nodeStatus': 'Status',
        'proxy.nodeUsable': 'Usable',
        'proxy.nodeInvalid': 'Invalid',
        'proxy.nodeUntested': 'Untested',
        'proxy.assignments': 'Active API assignments',
        'proxy.direct': 'Direct (no usable node)',
        'proxy.noAssignments': 'No active API keys.',
        'proxy.corePath': 'Custom sing-box path (optional)',
        'proxy.installHint': 'First use downloads sing-box (~30 MB) into the plugin data folder; if the download fails, point the core path at a local sing-box binary.',
        'proxy.lastCheck': 'Last check',
        'proxy.saveSettings': 'Save settings',
        'proxy.fetchDone': 'Fetched: {n} nodes',
        'proxy.tlsRepaired': 'Auto-fixed the TLS flag on {n} vmess node(s) (marked TLS in the subscription, but the server is plaintext ws)',
        'proxy.searchPlaceholder': 'Search node name or type…',
        'proxy.filter.all': 'All',
        'proxy.filter.enabled': 'Enabled',
        'proxy.filter.usable': 'Usable',
        'proxy.filter.failed': 'Failed',
        'proxy.filter.untested': 'Untested',
        'proxy.filter.disabled': 'Disabled',
        'proxy.selected': 'Selected',
        'proxy.enableSelected': 'Enable selected',
        'proxy.disableSelected': 'Disable selected',
        'proxy.selectAll': 'Select visible',
        'proxy.clearSelection': 'Clear selection',
        'proxy.selectHint': 'Click a row to select; Shift for a range, Ctrl/⌘ to toggle; drag inside the list to box-select.',
        'proxy.enableNode': 'Enable this node',
        'proxy.selectionDone': 'Updated {n} node(s)',
        'proxy.applying': 'Applying…',
        'proxy.noMatch': 'No matching nodes.',
        'accounts.inUse': 'In use',
        'accounts.inUseSummary': 'In use: {used} / {total} APIs',
        'proxy.nodeAutoDisabled': 'Auto-disabled (dead)',
        'proxy.deleteSelected': 'Delete selected',
        'proxy.deleteSelectedConfirm': 'Confirm delete selected?',
        'proxy.deleteDone': 'Deleted {n} node(s) — re-subscribing will not bring them back',
        'proxy.deletedTitle': 'Deleted nodes',
        'proxy.deletedHint': 'Deletion persists by node fingerprint: identical nodes are skipped on re-subscribe. Restore them here if needed (restored nodes start disabled).',
        'proxy.deletedEmpty': 'No deleted nodes',
        'proxy.restore': 'Restore',
        'proxy.restoreAll': 'Restore all',
        'proxy.restoreDone': 'Restored {n} node(s)',
        'proxy.testAllTitle': 'Test all nodes (including disabled ones)',
        'proxy.inUse': 'In use',
        'proxy.assignmentsInUse': 'In use: {n}',
        'proxy.noticeDismiss': 'Dismiss',
      },
    }

    const TABS = [
      { id: 'accounts', label: 'tab.accounts' },
      { id: 'models', label: 'tab.models' },
      { id: 'settings', label: 'tab.settings' },
      { id: 'proxy', label: 'tab.proxy' },
    ]

    const PROXY_FILTERS = [
      { id: 'all' },
      { id: 'enabled' },
      { id: 'usable' },
      { id: 'failed' },
      { id: 'untested' },
      { id: 'disabled' },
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
.dsap-alert{font-size:12px;line-height:1.5;color:var(--dsw-alias-state-error-primary,#ef4444);border:1px solid var(--dsw-alias-state-error-primary,#ef4444);border-radius:8px;padding:8px 10px}
.dsap-node-wrap{position:relative}
.dsap-marquee{position:absolute;border:1px solid var(--dsw-alias-button-info-fill,#7aaaff);background:color-mix(in srgb,var(--dsw-alias-button-info-fill,#7aaaff) 14%,transparent);border-radius:4px;pointer-events:none;z-index:5}
.dsap-node-card{gap:8px}
.dsap-node-tools{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between}
.dsap-filters{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.dsap-filter{appearance:none;font:inherit;font-size:11px;line-height:1.3;display:inline-flex;align-items:center;gap:5px;border:1px solid var(--dsw-alias-border-l2,#ffffff1f);background:transparent;color:var(--dsw-alias-label-secondary,#cfd3d6);border-radius:999px;padding:3px 9px;cursor:pointer;white-space:nowrap}
.dsap-filter:hover{border-color:var(--dsw-alias-border-l1,#ffffff2e);color:var(--dsw-alias-label-primary,#f9fafb)}
.dsap-filter--on{background:var(--dsw-alias-bg-layer-2,#2c2c2e);color:var(--dsw-alias-label-primary,#f9fafb);border-color:var(--dsw-alias-border-l1,#ffffff33);font-weight:600}
.dsap-filter-count{font-variant-numeric:tabular-nums;opacity:.75;font-weight:500}
.dsap-search{flex:1 1 160px;min-width:130px;max-width:260px;padding:5px 9px}
.dsap-selectbar{justify-content:space-between}
.dsap-selbar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:6px 8px;border-radius:8px;border:1px solid var(--dsw-alias-button-info-fill,#7aaaff);background:color-mix(in srgb,var(--dsw-alias-button-info-fill,#7aaaff) 8%,transparent)}
.dsap-selcount{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary,#f9fafb);margin-right:2px}
.dsap-node{display:flex;align-items:center;gap:8px;border:1px solid var(--dsw-alias-border-l2,#ffffff14);background:var(--dsw-alias-bg-layer-2,#2c2c2e);border-radius:8px;padding:6px 9px;font-size:12px;cursor:pointer}
.dsap-node:hover{border-color:var(--dsw-alias-border-l1,#ffffff2e)}
.dsap-node--off{opacity:.55}
.dsap-node--sel{outline:2px solid var(--dsw-alias-button-info-fill,#7aaaff);outline-offset:-2px;background:color-mix(in srgb,var(--dsw-alias-button-info-fill,#7aaaff) 10%,var(--dsw-alias-bg-layer-2,#2c2c2e))}
.dsap-node input[type=checkbox]{accent-color:var(--dsw-alias-brand-primary,#2563eb);flex:0 0 auto;cursor:pointer;margin:0}
.dsap-node-name{flex:1 1 180px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsap-type{flex:0 0 auto;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;text-transform:uppercase;letter-spacing:.03em;color:var(--dsw-alias-label-tertiary,#adb2b8);border:1px solid var(--dsw-alias-border-l2,#ffffff1f);border-radius:999px;padding:1px 7px;line-height:1.6}
.dsap-latency{font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary,#cfd3d6);min-width:56px;text-align:right}
.dsap-node-list{display:flex;flex-direction:column;gap:4px;max-height:460px;overflow-y:auto;user-select:none;padding:2px}
.dsap-panel{display:flex;flex-direction:column;gap:12px;min-width:0}
.dsap-card{border:1px solid var(--dsw-alias-border-l2,#ffffff1f);background:var(--dsw-alias-bg-layer-1,#232324);border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:10px;min-width:0}
.dsap-card-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.dsap-card-title{font-size:14px;font-weight:600;line-height:20px}
.dsap-hint{font-size:12px;line-height:1.55;color:var(--dsw-alias-label-tertiary,#adb2b8)}
.dsap-notice{font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary,#cfd3d6);border:1px solid var(--dsw-alias-border-l1,#ffffff0f);border-radius:8px;padding:8px 10px;background:var(--dsw-alias-bg-layer-2,#2c2c2e)}
.dsap-notice--warn{color:var(--dsw-alias-state-warn-primary,#f59e0b);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 8%,var(--dsw-alias-bg-layer-2,#2c2c2e))}
.dsap-check{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-primary,#f9fafb);cursor:pointer;user-select:none}
.dsap-check input[type=checkbox]{accent-color:var(--dsw-alias-brand-primary,#f9fafb);width:14px;height:14px;margin:0}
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
.dsap-chip--busy{border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary,#22c55e) 55%,transparent);color:var(--dsw-alias-state-success-primary,#22c55e);background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#22c55e) 10%,transparent)}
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
                (account.inflight ?? 0) > 0 ? h('span', { className: 'dsap-current' }, t('accounts.inUse')) : null,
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

    /* ------------------------------------------------------------ proxy tab */

    function ProxyPanel(props) {
      const t = props.t
      const [status, setStatus] = React.useState(props.status || null)
      const [error, setError] = React.useState('')
      const [notice, setNotice] = React.useState('')
      const [busy, setBusy] = React.useState('')
      const [url, setUrl] = React.useState('')
      const [intervalText, setIntervalText] = React.useState('')
      const [corePath, setCorePath] = React.useState('')
      const [query, setQuery] = React.useState('')
      const [filter, setFilter] = React.useState('all')
      const [selected, setSelected] = React.useState({})
      const [confirmDelete, setConfirmDelete] = React.useState(false)
      const [marquee, setMarquee] = React.useState(null)
      const listRef = React.useRef(null)
      const wrapRef = React.useRef(null)
      const suppressClickRef = React.useRef(false)
      const anchorRef = React.useRef(null)
      const [, setTick] = React.useState(0)

      const refresh = React.useCallback(async () => {
        try { const next = await loadStatus(); if (next && next.ok) { setStatus(next); setError('') } } catch (e) { /* keep last */ }
      }, [])

      React.useEffect(() => {
        let disposed = false
        const timer = setInterval(() => { if (!disposed) refresh() }, 2500)
        const ticker = setInterval(() => { if (!disposed) setTick((v) => (v + 1) % 100000) }, 1000)
        return () => { disposed = true; clearInterval(timer); clearInterval(ticker) }
      }, [refresh])

      const proxy = (status && status.proxy) || null
      React.useEffect(() => {
        if (proxy && intervalText === '') setIntervalText(String(proxy.checkMinutes || 10))
      }, [proxy, intervalText])
      const selectedKey = Object.keys(selected).join(',')
      React.useEffect(() => { setConfirmDelete(false) }, [selectedKey])

      const run = React.useCallback(async (key, payload) => {
        setBusy(key); setError('')
        try {
          const response = await postAction(payload)
          if (response && response.status && response.status.ok) setStatus(response.status)
          if (response && response.ok === false) { setError(response.error || t('error.action')); return null }
          return response
        } catch (e) {
          setError(t('error.action') + (e && e.message ? e.message : String(e)))
          return null
        } finally { setBusy('') }
      }, [t])

      const runFetch = React.useCallback(async () => {
        const response = await run('fetch', { action: 'proxy.refresh' })
        if (response && response.result) {
          const result = response.result
          const repaired = Number(result.tlsRepaired) || 0
          setNotice(fillVars(t('proxy.fetchDone'), { n: result.nodes ?? 0 }) + (repaired > 0 ? ' · ' + fillVars(t('proxy.tlsRepaired'), { n: repaired }) : ''))
        }
        return response
      }, [run, t])

      const deleteSelection = async () => {
        const ids = Object.keys(selected)
        if (ids.length === 0) return
        if (!confirmDelete) { setConfirmDelete(true); return }
        setConfirmDelete(false)
        const response = await run('sel-del', { action: 'proxy.deleteNodes', nodeIds: ids })
        if (response && response.ok !== false) {
          setSelected({}); anchorRef.current = null
          setNotice(fillVars(t('proxy.deleteDone'), { n: (response.result && response.result.deleted) || 0 }))
        }
      }

      const restoreOne = async (fp) => {
        const response = await run('restore', { action: 'proxy.restoreNodes', fps: [fp] })
        if (response && response.ok !== false) setNotice(fillVars(t('proxy.restoreDone'), { n: (response.result && response.result.restored) || 0 }))
      }

      const restoreAll = async () => {
        if (deleted.length === 0) return
        const response = await run('restore-all', { action: 'proxy.restoreNodes', fps: deleted.map((d) => d.fp) })
        if (response && response.ok !== false) setNotice(fillVars(t('proxy.restoreDone'), { n: (response.result && response.result.restored) || 0 }))
      }

      if (!proxy) return h('div', { className: 'dsap-card' }, h('div', { className: 'dsap-hint' }, t('loading')))

      const nodes = proxy.nodes || EMPTY
      const assignments = proxy.assignments || EMPTY
      const deleted = proxy.deleted || EMPTY
      const core = proxy.core || {}
      const usedNodeIds = new Set(assignments.filter((a) => !a.direct && (a.inflight ?? 0) > 0).map((a) => a.nodeId))
      const sub = proxy.subscription || {}
      const testing = proxy.testing || {}
      const installing = proxy.installing || {}
      const alert = proxy.alert
      const coreStatusText = { not_installed: t('proxy.coreNotInstalled'), stopped: t('proxy.coreStopped'), starting: t('proxy.coreStarting'), running: t('proxy.coreRunning'), error: t('proxy.coreError') }[core.status] || core.status || '—'
      const coreTone = core.status === 'running' ? 'ok' : core.status === 'error' ? 'err' : 'warn'
      const saveSettings = (extra) => {
        const minutes = Number(intervalText)
        if (!Number.isFinite(minutes) || minutes <= 0) { setError(t('proxy.checkInterval')); return Promise.resolve(null) }
        return run('settings', Object.assign({ action: 'proxy.save', checkMinutes: minutes, corePath }, extra || {}))
      }
      const counts = {
        all: nodes.length,
        enabled: nodes.filter((n) => n.enabled === true).length,
        usable: nodes.filter((n) => n.enabled === true && n.ok === true).length,
        failed: nodes.filter((n) => n.enabled === true && n.ok === false).length,
        untested: nodes.filter((n) => n.enabled === true && n.ok === null).length,
        disabled: nodes.filter((n) => n.enabled !== true).length,
      }
      const keyword = query.trim().toLowerCase()
      const visible = nodes.filter((node) => {
        if (keyword !== '' && !(String(node.name) + ' ' + String(node.type)).toLowerCase().includes(keyword)) return false
        if (filter === 'enabled') return node.enabled === true
        if (filter === 'usable') return node.enabled === true && node.ok === true
        if (filter === 'failed') return node.enabled === true && node.ok === false
        if (filter === 'untested') return node.enabled === true && node.ok === null
        if (filter === 'disabled') return node.enabled !== true
        return true
      })
      const selectedIds = Object.keys(selected)
      const selectMany = (ids) => {
        const next = {}
        for (const id of ids) next[id] = true
        setSelected(next)
        anchorRef.current = ids.length > 0 ? ids[ids.length - 1] : null
      }
      const applySelection = async (enabled) => {
        const ids = Object.keys(selected)
        if (ids.length === 0) return
        const response = await run(enabled ? 'sel-on' : 'sel-off', { action: 'proxy.setNodes', nodeIds: ids, enabled })
        if (response && response.ok !== false) setNotice(fillVars(t('proxy.selectionDone'), { n: (response.result && response.result.changed) || 0 }))
      }
      const handleListClick = (event) => {
        if (suppressClickRef.current) return
        const target = event.target
        if (target && target.closest && target.closest('input,button,a,label,select')) return
        const rowEl = target && target.closest ? target.closest('[data-node-id]') : null
        if (!rowEl) { setSelected({}); anchorRef.current = null; return }
        const id = rowEl.getAttribute('data-node-id')
        const order = listRef.current ? Array.from(listRef.current.querySelectorAll('[data-node-id]')).map((el) => el.getAttribute('data-node-id')) : [id]
        if (event.shiftKey && anchorRef.current) {
          const from = order.indexOf(anchorRef.current)
          const to = order.indexOf(id)
          if (from >= 0 && to >= 0) {
            const lo = Math.min(from, to)
            const hi = Math.max(from, to)
            setSelected((prev) => {
              const next = Object.assign({}, prev)
              for (let i = lo; i <= hi; i++) next[order[i]] = true
              return next
            })
            return
          }
        }
        if (event.ctrlKey || event.metaKey) {
          setSelected((prev) => {
            const next = Object.assign({}, prev)
            if (next[id]) delete next[id]
            else next[id] = true
            return next
          })
          anchorRef.current = id
          return
        }
        setSelected({ [id]: true })
        anchorRef.current = id
      }
      const handleListPointerDown = (event) => {
        if (event.button !== undefined && event.button !== 0) return
        const target = event.target
        if (target && target.closest && target.closest('input,button,a,label,select')) return
        const wrap = wrapRef.current
        if (!wrap) return
        const rect = wrap.getBoundingClientRect()
        const startX = event.clientX - rect.left
        const startY = event.clientY - rect.top
        const additive = event.ctrlKey || event.metaKey
        const baseSelection = additive ? Object.assign({}, selected) : {}
        let moved = false
        const onMove = (ev) => {
          const dx = ev.clientX - rect.left - startX
          const dy = ev.clientY - rect.top - startY
          if (!moved && Math.abs(dx) < 5 && Math.abs(dy) < 5) return
          moved = true
          try { ev.preventDefault() } catch { /* ignore */ }
          const left = Math.max(0, Math.min(startX, startX + dx))
          const right = Math.max(0, Math.min(rect.width, Math.max(startX, startX + dx)))
          const top = Math.max(0, Math.min(startY, startY + dy))
          const bottom = Math.max(0, Math.min(rect.height, Math.max(startY, startY + dy)))
          setMarquee({ left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) })
          const next = Object.assign({}, baseSelection)
          const list = listRef.current
          if (list) {
            for (const el of list.querySelectorAll('[data-node-id]')) {
              const r = el.getBoundingClientRect()
              const rl = r.left - rect.left
              const rt = r.top - rect.top
              if (rl < right && rl + r.width > left && rt < bottom && rt + r.height > top) next[el.getAttribute('data-node-id')] = true
            }
          }
          setSelected(next)
        }
        const onUp = () => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          window.removeEventListener('pointercancel', onUp)
          setMarquee(null)
          if (moved) {
            suppressClickRef.current = true
            setTimeout(() => { suppressClickRef.current = false }, 0)
          }
        }
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
        window.addEventListener('pointercancel', onUp)
      }

      return h('div', { className: 'dsap-proxy' },
        h('section', { className: 'dsap-card' },
          h('div', { className: 'dsap-card-title' }, t('proxy.title')),
          h('div', { className: 'dsap-hint' }, t('proxy.hint')),
          error ? h('div', { className: 'dsap-error' }, error) : null,
          notice ? h('div', { className: 'dsap-ok' }, notice) : null,
          alert
            ? h('div', { className: 'dsap-alert' }, t('proxy.alert') + ' · ' + t('proxy.usableNodes') + ' ' + alert.usableNodes + ' < ' + t('proxy.activeApis') + ' ' + alert.activeApis + '（' + t('proxy.missing') + ' ' + alert.missing + '）')
            : proxy.enabled ? h('div', { className: 'dsap-ok' }, t('proxy.healthy')) : null,
          proxy.nodeNotice
            ? h('div', { className: 'dsap-notice dsap-notice--warn' },
                h('span', null, proxy.nodeNotice.message || ''),
                h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: () => run('notice', { action: 'proxy.clearNotice' }) }, t('proxy.noticeDismiss')),
              )
            : null,
          h('div', { className: 'dsap-row' },
            h('span', { className: 'dsap-meta' }, t('proxy.subscription') + '：' + (sub.set ? t('proxy.subscriptionSaved') + sub.host : t('proxy.subscriptionUnset'))),
          ),
          sub.fetchedAt ? h('div', { className: 'dsap-hint' }, t('proxy.fetchedAt') + '：' + formatTime(sub.fetchedAt) + ' · ' + t('proxy.nodeCount') + ' ' + sub.nodeCount) : null,
          sub.tlsRepaired > 0 ? h('div', { className: 'dsap-hint' }, fillVars(t('proxy.tlsRepaired'), { n: sub.tlsRepaired })) : null,
          sub.error ? h('div', { className: 'dsap-error' }, sub.error) : null,
          h('div', { className: 'dsap-form' },
            h('input', {
              className: 'dsap-input',
              type: 'password',
              autoComplete: 'off',
              placeholder: t('proxy.subscriptionPlaceholder'),
              value: url,
              disabled: Boolean(busy),
              onChange: (e) => setUrl(e.target.value),
            }),
            h('button', {
              className: 'dsap-btn dsap-btn--primary',
              type: 'button',
              disabled: Boolean(busy) || url.trim() === '',
              onClick: async () => {
                setNotice('')
                const saved = await run('save', { action: 'proxy.save', subscriptionUrl: url.trim() })
                if (saved) { setUrl(''); await runFetch() }
              },
            }, busy === 'save' || busy === 'fetch' ? t('proxy.fetching') : t('proxy.saveAndFetch')),
            sub.set ? h('button', {
              className: 'dsap-btn',
              type: 'button',
              disabled: Boolean(busy),
              onClick: () => { setNotice(''); runFetch() },
            }, t('proxy.fetch')) : null,
          ),
          h('div', { className: 'dsap-row' },
            h('label', { className: 'dsap-meta', style: { display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' } },
              h('input', {
                type: 'checkbox',
                checked: proxy.enabled === true,
                disabled: Boolean(busy),
                onChange: (e) => run('enabled', { action: 'proxy.save', enabled: e.target.checked }),
              }),
              t('proxy.enabled'),
            ),
            h('span', { className: 'dsap-meta' }, t('proxy.checkInterval')),
            h('input', {
              className: 'dsap-input',
              type: 'number',
              min: 1,
              step: 1,
              style: { width: '80px' },
              value: intervalText,
              disabled: Boolean(busy),
              onChange: (e) => setIntervalText(e.target.value),
            }),
            h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: () => saveSettings() }, t('proxy.saveSettings')),
          ),
          h('div', { className: 'dsap-row' },
            h('span', { className: 'dsap-meta' }, t('proxy.corePath')),
            h('input', {
              className: 'dsap-input',
              type: 'text',
              placeholder: 'C:\\…\\sing-box.exe',
              style: { flex: '1 1 220px' },
              value: corePath,
              disabled: Boolean(busy),
              onChange: (e) => setCorePath(e.target.value),
            }),
            h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: () => saveSettings() }, t('proxy.save')),
          ),
          h('div', { className: 'dsap-hint' }, t('proxy.installHint')),
        ),

        h('section', { className: 'dsap-card' },
          h('div', { className: 'dsap-card-head' },
            h('div', { className: 'dsap-card-title' }, t('proxy.core')),
            h('span', { className: 'dsap-badge dsap-badge--' + coreTone }, coreStatusText + (core.version ? ' · ' + core.version : '')),
          ),
          core.lastError ? h('div', { className: 'dsap-error' }, core.lastError) : null,
          installing.running ? h('div', { className: 'dsap-hint' }, installing.message || t('proxy.installing')) : null,
          h('div', { className: 'dsap-row' },
            h('button', { className: 'dsap-btn', type: 'button', disabled: Boolean(busy), onClick: () => run('install', { action: 'proxy.installCore' }) }, installing.running ? t('proxy.installing') : t('proxy.install')),
            h('button', { className: 'dsap-btn', type: 'button', disabled: Boolean(busy) || !proxy.enabled, onClick: () => run('restart', { action: 'proxy.restart' }) }, t('proxy.restart')),
            h('button', { className: 'dsap-btn', type: 'button', disabled: Boolean(busy), onClick: () => run('stop', { action: 'proxy.stop' }) }, t('proxy.stop')),
          ),
        ),

        h('section', { className: 'dsap-card dsap-node-card' },
          h('div', { className: 'dsap-card-head' },
            h('div', { className: 'dsap-card-title' }, t('proxy.nodes') + ' · ' + counts.enabled + '/' + counts.all),
            h('div', { className: 'dsap-row' },
              testing.running ? h('span', { className: 'dsap-hint' }, t('proxy.testing') + ' ' + testing.done + '/' + testing.total + '…') : null,
              h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', title: t('proxy.testAllTitle'), disabled: Boolean(busy) || testing.running || !proxy.enabled || core.status !== 'running', onClick: () => run('test', { action: 'proxy.test' }) }, t('proxy.test')),
              h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy) || nodes.length === 0, onClick: () => run('enableAll', { action: 'proxy.enableAll' }) }, t('proxy.enableAll')),
              h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy) || nodes.length === 0, onClick: () => run('disableAll', { action: 'proxy.disableAll' }) }, t('proxy.disableAll')),
            ),
          ),
          h('div', { className: 'dsap-node-tools' },
            h('div', { className: 'dsap-filters' }, PROXY_FILTERS.map((item) => h('button', {
              key: item.id,
              type: 'button',
              className: 'dsap-filter' + (filter === item.id ? ' dsap-filter--on' : ''),
              onClick: () => setFilter(item.id),
            }, h('span', { className: 'dsap-filter-label' }, t('proxy.filter.' + item.id)), h('span', { className: 'dsap-filter-count' }, String(counts[item.id]))))),
            h('input', {
              className: 'dsap-input dsap-search',
              type: 'search',
              placeholder: t('proxy.searchPlaceholder'),
              value: query,
              onChange: (e) => setQuery(e.target.value),
            }),
          ),
          selectedIds.length > 0
            ? h('div', { className: 'dsap-selbar' },
                h('span', { className: 'dsap-selcount' }, t('proxy.selected') + ' ' + selectedIds.length),
                h('button', { className: 'dsap-btn dsap-btn--small dsap-btn--primary', type: 'button', disabled: Boolean(busy), onClick: () => applySelection(true) }, busy === 'sel-on' ? t('proxy.applying') : t('proxy.enableSelected')),
                h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: () => applySelection(false) }, busy === 'sel-off' ? t('proxy.applying') : t('proxy.disableSelected')),
                h('button', { className: 'dsap-btn dsap-btn--small ' + (confirmDelete ? 'dsap-btn--confirm' : 'dsap-btn--danger'), type: 'button', disabled: Boolean(busy) || testing.running, onClick: deleteSelection }, confirmDelete ? t('proxy.deleteSelectedConfirm') : t('proxy.deleteSelected')),
                h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy) || visible.length === 0, onClick: () => selectMany(visible.map((n) => n.id)) }, t('proxy.selectAll')),
                h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: () => { setSelected({}); anchorRef.current = null } }, t('proxy.clearSelection')),
              )
            : h('div', { className: 'dsap-row dsap-selectbar' },
                h('span', { className: 'dsap-hint' }, t('proxy.selectHint')),
                h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy) || visible.length === 0, onClick: () => selectMany(visible.map((n) => n.id)) }, t('proxy.selectAll')),
              ),
          proxy.checkedAt ? h('div', { className: 'dsap-hint' }, t('proxy.lastCheck') + '：' + formatTime(proxy.checkedAt)) : null,
          nodes.length === 0
            ? h('div', { className: 'dsap-empty' }, t('proxy.noNodes'))
            : h('div', { className: 'dsap-node-wrap', ref: wrapRef },
                h('div', {
                  className: 'dsap-node-list',
                  ref: listRef,
                  onClick: handleListClick,
                  onPointerDown: handleListPointerDown,
                }, visible.length === 0
                  ? h('div', { className: 'dsap-empty' }, t('proxy.noMatch'))
                  : visible.map((node) => {
                      const stateText = node.enabled
                        ? (node.ok === true ? t('proxy.nodeUsable') : node.ok === false ? t('proxy.nodeInvalid') : t('proxy.nodeUntested'))
                        : (node.autoDisabled ? t('proxy.nodeAutoDisabled') : '—')
                      const tone = node.enabled && node.ok === true ? 'ok' : ((node.enabled && node.ok === false) || (!node.enabled && node.autoDisabled)) ? 'err' : 'warn'
                      return h('div', {
                        key: node.id,
                        'data-node-id': node.id,
                        className: 'dsap-node' + (node.enabled ? '' : ' dsap-node--off') + (selected[node.id] ? ' dsap-node--sel' : ''),
                      },
                        h('input', {
                          type: 'checkbox',
                          title: t('proxy.enableNode'),
                          'aria-label': node.name,
                          checked: node.enabled === true,
                          disabled: Boolean(busy),
                          onChange: (e) => run('node-' + node.id, { action: 'proxy.toggleNode', nodeId: node.id, enabled: e.target.checked }),
                        }),
                        h('span', { className: 'dsap-node-name', title: node.name }, node.name),
                        h('span', { className: 'dsap-type' }, node.type),
                        h('span', { className: 'dsap-latency' }, node.enabled && node.ok === true && typeof node.latencyMs === 'number' ? node.latencyMs + ' ms' : '—'),
                        h('span', { className: 'dsap-badge dsap-badge--' + tone }, stateText),
                        usedNodeIds.has(node.id) ? h('span', { className: 'dsap-badge dsap-badge--ok' }, t('proxy.inUse')) : null,
                      )
                    })),
                marquee ? h('div', { className: 'dsap-marquee', style: { left: marquee.left + 'px', top: marquee.top + 'px', width: marquee.width + 'px', height: marquee.height + 'px' } }) : null,
              ),
        ),

        h('section', { className: 'dsap-card' },
          h('div', { className: 'dsap-card-title' }, t('proxy.assignments') + (assignments.some((a) => (a.inflight ?? 0) > 0) ? ' · ' + fillVars(t('proxy.assignmentsInUse'), { n: assignments.filter((a) => (a.inflight ?? 0) > 0).length }) : '')),
          assignments.length === 0
            ? h('div', { className: 'dsap-empty' }, t('proxy.noAssignments'))
            : h('div', { className: 'dsap-chips' }, assignments.map((a) => {
                const busyNow = (a.inflight ?? 0) > 0
                return h('span', {
                  key: a.accountId,
                  className: 'dsap-chip' + (busyNow ? ' dsap-chip--busy' : ''),
                }, a.accountName + ' → ' + (a.direct ? t('proxy.direct') : a.nodeName + (typeof a.latencyMs === 'number' ? ' · ' + a.latencyMs + ' ms' : '')) + (busyNow ? ' · ' + t('proxy.inUse') : ''))
              })),
        ),

        h('section', { className: 'dsap-card' },
          h('div', { className: 'dsap-card-head' },
            h('div', { className: 'dsap-card-title' }, t('proxy.deletedTitle') + (deleted.length > 0 ? ' · ' + deleted.length : '')),
            deleted.length > 0 ? h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: restoreAll }, t('proxy.restoreAll')) : null,
          ),
          h('div', { className: 'dsap-hint' }, t('proxy.deletedHint')),
          deleted.length === 0
            ? h('div', { className: 'dsap-empty' }, t('proxy.deletedEmpty'))
            : h('div', { className: 'dsap-chips' }, deleted.map((d) => h('span', { key: d.fp, className: 'dsap-chip' },
                (d.name || d.fp) + (d.type ? ' · ' + d.type : '') + (d.deletedAt ? ' · ' + formatTime(d.deletedAt) : '') + ' ',
                h('button', { className: 'dsap-btn dsap-btn--small', type: 'button', disabled: Boolean(busy), onClick: () => restoreOne(d.fp) }, t('proxy.restore')),
              ))),
        ),
      )
    }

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
      const [maxConcurrent, setMaxConcurrent] = React.useState('2')
      const [minInterval, setMinInterval] = React.useState('300')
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
      const settings = (status && status.settings) || { strategy: 'fill-first', defaultEffort: 'auto', quotaCooldownMinutes: 30, contextWindowK: DEFAULT_CONTEXT_K, smoothRequests: false, maxConcurrent: 2, minIntervalMs: 300 }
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
        setMaxConcurrent(String(settings.maxConcurrent ?? 2))
      }, [settings.maxConcurrent])

      React.useEffect(() => {
        setMinInterval(String(settings.minIntervalMs ?? 300))
      }, [settings.minIntervalMs])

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
        const seen = new Set()
        const items = []
        let duplicated = 0
        for (const line of String(bulkText).split(/\r?\n/u)) {
          const apiKey = line.trim()
          if (apiKey === '') continue
          if (seen.has(apiKey)) { duplicated++; continue }
          seen.add(apiKey)
          items.push({ apiKey })
        }
        if (items.length === 0) { setError(t('accounts.bulkEmpty')); return }
        const response = await runAction('addBulk', { action: 'addBulk', items })
        const result = response && response.result
        if (result) {
          const added = (result.added || []).length
          const skipped = (result.skipped || []).length + duplicated
          let message = fillVars(t('accounts.bulkDone'), { n: added }) + (skipped > 0 ? ' · ' + fillVars(t('accounts.bulkSkipped'), { n: skipped }) : '')
          const reasons = (result.skipped || []).slice(0, 3)
          if (reasons.length > 0) message += ' · ' + reasons.join('；')
          setNotice(message)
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
          setRow('strategy', t('settings.strategy'), t('settings.strategy.' + settings.strategy) + ' ' + t('settings.lruHint'),
            h('select', {
              className: 'dsap-select',
              value: settings.strategy,
              disabled: Boolean(busy),
              onChange: (e) => { setNotice(''); saveSettings({ strategy: e.target.value }, 'strategy') },
            },
              h('option', { value: 'fill-first' }, t('settings.strategy.fill-first.short')),
              h('option', { value: 'round-robin' }, t('settings.strategy.round-robin.short')),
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
          setRow('smooth', t('settings.smooth'), t('settings.smoothHint'),
            h('label', { className: 'dsap-check' },
              h('input', {
                type: 'checkbox',
                checked: settings.smoothRequests === true,
                disabled: Boolean(busy),
                onChange: (e) => { setNotice(''); saveSettings({ smoothRequests: e.target.checked === true }, 'smooth') },
              }),
              h('span', null, settings.smoothRequests === true ? t('settings.smoothOn') : t('settings.smoothOff')),
            ),
          ),
          setRow('concurrency', t('settings.maxConcurrent'), t('settings.maxConcurrentHint'),
            [
              h('input', {
                key: 'input',
                className: 'dsap-input dsap-num',
                type: 'number',
                min: 1,
                max: 8,
                step: 1,
                value: maxConcurrent,
                disabled: Boolean(busy) || settings.smoothRequests !== true,
                onChange: (e) => setMaxConcurrent(e.target.value),
              }),
              h('button', {
                key: 'save',
                className: 'dsap-btn dsap-btn--small',
                type: 'button',
                disabled: Boolean(busy) || settings.smoothRequests !== true,
                onClick: () => {
                  const value = Number(maxConcurrent)
                  if (!Number.isFinite(value) || value < 1) { setError(t('settings.invalidConcurrency')); return }
                  saveSettings({ maxConcurrent: Math.floor(value) }, 'settings')
                },
              }, t('settings.save')),
            ],
          ),
          setRow('interval', t('settings.minInterval'), t('settings.minIntervalHint'),
            [
              h('input', {
                key: 'input',
                className: 'dsap-input dsap-num',
                type: 'number',
                min: 0,
                max: 5000,
                step: 50,
                value: minInterval,
                disabled: Boolean(busy) || settings.smoothRequests !== true,
                onChange: (e) => setMinInterval(e.target.value),
              }),
              h('button', {
                key: 'save',
                className: 'dsap-btn dsap-btn--small',
                type: 'button',
                disabled: Boolean(busy) || settings.smoothRequests !== true,
                onClick: () => {
                  const value = Number(minInterval)
                  if (!Number.isFinite(value) || value < 0) { setError(t('settings.invalidInterval')); return }
                  saveSettings({ minIntervalMs: Math.floor(value) }, 'settings')
                },
              }, t('settings.save')),
            ],
          ),
        ),
        h('div', { className: 'dsap-notice' }, t('banner.usage'), h('br'), t('banner.storage')),
      )

      const sharedLimit = status && status.sharedLimit
      const sharedSeconds = sharedLimit && sharedLimit.active && sharedLimit.until
        ? Math.max(1, Math.ceil((sharedLimit.until - Date.now()) / 1000))
        : 0
      const content = tab === 'models' ? modelsPanel
        : tab === 'settings' ? settingsPanel
        : tab === 'proxy' ? h(ProxyPanel, { status, t })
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
        sharedSeconds > 0 ? h('div', { className: 'dsap-notice dsap-notice--warn' }, fillVars(t('sharedLimit.banner'), { s: sharedSeconds })) : null,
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
