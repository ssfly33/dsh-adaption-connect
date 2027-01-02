# dsh-adaption-connect

An [Adaption](https://adaptionlabs.ai) provider for **DeepSeek Harness (DSH)**. It puts any number of Adaption API keys
behind one model provider (`adaption`) and fails over automatically when a key runs out of credits, hits a rate limit,
is rejected, or the upstream is down.

[中文说明](#中文说明) · [Install](#install) · [Configuration](#configuration) · [How failover works](#how-failover-works) · [Models](#models) · [Troubleshooting](#troubleshooting)

## Features

- **Key pool** — add as many Adaption keys (`pt_live_…`) as you like. A request moves to the next usable account when the
  current one is exhausted (quota), rate limited, rejected (auth), or failing. A pool that is already streaming output
  never retries, so no duplicated content is produced.
- **Selection strategy** — `fill-first` (inside a session, keep the assigned account until it is exhausted or fails;
  default) or `round-robin` (inside a session, the first request of a new binding uses the LRU placement, then every
  success advances to the next account). When every account is cooling down, the pool waits for the nearest one to
  thaw (bounded) and retries once.
- **Built-in load balancing (LRU)** — there is no separate "least-used" mode any more. Every new conversation, every
  subagent and the first request of a different model inside a conversation is automatically placed on the
  least-recently-used ready key (never-used keys first; ties follow pool order). A claim is timestamped so a burst of
  new sessions and subagents spreads over different keys.
- **Session affinity** — a conversation keeps its account per model for 24 h. Subagents no longer inherit their
  parent's account; switching models inside a conversation picks that model's own LRU-assigned key.
- **Bulk import & batch probes** — paste one key per line to add many accounts at once; "Probe all accounts" and
  "Probe all models" run in the background with live progress; "Show full keys" reveals the stored keys for copying.
- **Runtime retry cooperation** — when DSH's retry layer is active, the adapter advertises a scaled retry budget
  (8–24 re-entries, 300 ms → 5 s backoff) and clamps upstream `Retry-After` hints, so short blips retry quickly while
  long cooldowns surface to the model immediately instead of burning retries.
- **Shared / IP rate-limit breaker** — when several distinct keys hit `429` inside a 20 s window (2 keys in a 2-key
  pool, otherwise 3), the pool pauses instead of trying every remaining key, and the request fails fast with a Chinese
  message carrying the recovery countdown (45 s + up to 3 s jitter, or the largest `Retry-After` hint clamped to
  15–120 s). Any successful request or expiry clears the breaker. This does not change the egress IP; it stops
  hammering the same shared limit.
- **Optional request smoothing** — off by default: `smoothRequests` caps concurrent streaming requests
  (`maxConcurrent`, default 2) and spaces request starts (`minIntervalMs`, default 300 ms) to avoid burst-triggered
  limits. Configure it in **Settings → Adaption → 设置**.
- **Model catalog** — refresh from the enabled accounts' `GET /models?type=hosted`; the merged list is pushed to DSH so
  the model picker updates without a restart. Built-in metadata (context window, modalities, prices) ships for the hosted
  models Adaption lists today.
- **Reasoning depth** — hosted models expose `off / minimal / low / medium / high / xhigh / max` in DSH, mapped to
  Adaption's `reasoning_effort`. A default depth can be configured; `auto` omits the field and lets Adaption decide.
- **Usage and credit estimates** — Adaption has no balance endpoint, so the plugin multiplies the token usage it sees by
  the published price (credits per 1M tokens, cached input priced separately) and accumulates it per account. Fill in a
  "credits topped up" amount to see `topped up − estimated spend` (an estimate only, not a real balance).
- **Health checks** — per account: `Test` requests `GET /models`. Per model: `Test model` sends one minimal chat request
  (max 8 tokens, costs a little).
- **Settings page** — **Settings → Adaption**: account list (masked key, status, cooldown countdown, usage estimate),
  add/remove/disable/reset/reset-usage, strategy, model refresh, model tests. Provider settings also appear under
  **Settings → Models**.
- **Proxy node pool (optional)** — a `Proxy` tab inside **Settings → Adaption** turns a sing-box subscription into a
  cleaned list of proxy nodes, runs the pinned sing-box core, binds one node per active API key and tests the enabled
  nodes on a timer. See [Proxy node pool (sing-box)](#proxy-node-pool-sing-box).

## Requirements

- DSH `0.1.7-rc.1` or newer, below `0.5.0-0`.
- An Adaption API key from <https://adaptionlabs.ai>. Requests go to `https://api.prod.adaptionlabs.ai/api/v1`.

## Install

From this repository:

```sh
dsh plugin --profile desktop add github:ssfly33/dsh-adaption-connect
```

From a local checkout (development):

```sh
dsh plugin --profile desktop add link:C:/path/to/dsh-adaption-connect
```

Restart the DSH process after installing, updating or removing the plugin. Then open **Settings → Models** and pick
`adaption` (Adaption), or **Settings → Adaption** to add your first key.

## Configuration

| Key (settings) | Default | Meaning |
| --- | --- | --- |
| `accounts` | `[]` | Key pool. Order is the failover order. `apiKey` uses DSH's `secret` role. |
| `strategy` | `fill-first` | Inside a session: `fill-first` or `round-robin`. New sessions/subagents always use the built-in LRU placement; a legacy `least-used` value is migrated to `round-robin`. |
| `defaultEffort` | `auto` | Default reasoning depth (`auto` = omit `reasoning_effort`). |
| `quotaCooldownMinutes` | `30` | How long an account is skipped after its credits are exhausted (402/quota). |
| `contextWindowK` | `4096` | Context size cap reported for Adaption models, in K tokens (the largest allowed; each model uses the smaller of this and its own maximum, so with the default every model gets its full window). |
| `models` | `[]` | Catalog last fetched from Adaption; empty means the built-in list. |
| `smoothRequests` | `false` | Optional throttle switch: cap concurrent streaming requests and space request starts apart. |
| `maxConcurrent` | `2` | Maximum in-flight streaming requests while `smoothRequests` is on (1–8). |
| `minIntervalMs` | `300` | Minimum gap in milliseconds between upstream request starts while `smoothRequests` is on (0–5000). |
| `proxyEnabled` | `false` | Send Adaption API requests through the proxy node pool (one node per active account when enough nodes are usable). |
| `proxySubscriptionUrl` | `""` | sing-box subscription URL (stored with DSH's `secret` role; only the host is echoed back in the status API). |
| `proxyCheckMinutes` | `10` | Minutes between health checks of the enabled proxy nodes (1–1440). |
| `proxyCorePath` | `""` | Optional path to an existing sing-box binary; empty downloads the pinned release into the plugin state folder. |

Settings live in the profile's `cordis.patch.yml` under this plugin's entry — the same place WorkBuddy keeps its
settings. Runtime measurements (usage, health, cooldowns) are kept separately in
`$DSH_HOME/adaption-connect/state.json` (default `~/.dsh/adaption-connect/state.json`, mode `0600`) so saving settings
never overwrites them.

> Context size: `contextWindowK` is what DSH reports to the model picker. If you also run a prompt-rewriting proxy such
> as `billion-context`, declare the same `context` / `output` values for these model ids there, otherwise the proxy may
> inflate `max_output_tokens` past what Adaption accepts and trigger a 429.

> Model names: the model picker shows each model as `Name · <context>M · x<input price>` — for example
> `DeepSeek V4.1 Flash · 1M · x0.30`. Context is in M tokens (`1024 × 1024`) after applying `contextWindowK`, and the
> multiplier is the input price in credits per 1M tokens as copied from Adaption's pricing (same numbers as the table
> below). The id stays visible in **Settings → Adaption → 模型**.

## How failover works

| Upstream result | Account state |
| --- | --- |
| success | `ok`, last latency recorded |
| `401` / `403` | disabled as `auth failed` (reset manually) |
| `402` / quota exhausted | cooling down for `max(Retry-After, quotaCooldownMinutes)` |
| `429` | cooling down for `max(Retry-After, 60s)` |
| network / `5xx` | cooling down for 15 s |

A streaming request that has already emitted a non-final chunk is not retried on another account: the error is surfaced
instead of duplicating output. Requests that fail before emitting anything switch accounts transparently.

When DSH's retry layer (`dsh-llm-retry`) is enabled, the adapter also reports a provider retry policy (8–24 re-entries
scaled to the pool size, 300 ms → 5 s backoff) so transient failures re-enter the pool even after the internal
candidate loop is exhausted. Waits the pool cannot satisfy within that window (every account cooling for minutes) are
surfaced with `providerRetryAfterMs`, which makes the runtime give up promptly instead of retrying futilely.

Account placement: a new conversation or subagent is bound to the least-recently-used ready account; subagents get
their own binding instead of their parent's. Bindings are kept per conversation + model for 24 h: switching to another
model picks another LRU-assigned account. In `fill-first` mode the bound account is reused until it fails or cools;
in `round-robin` mode the first request of a new binding uses its LRU account, and every success then advances to the
next ready account. A `429` cools the hit account (`max(Retry-After, 60 s)`), so the next request in the same
conversation uses the next ready account. Keys and model switches do not change the egress IP; if Adaption limits by
IP or a shared quota, rotating keys or models cannot bypass it.

Shared-limit protection: when 2 distinct keys (in a 2-key pool) or 3 distinct keys (larger pools) each get a `429`
within 20 s, the pool-level breaker engages. While it is active, new requests are not routed to accounts at all: they
immediately fail with `疑似共享/IP 限流，已暂停轮换，约 N 秒后自动恢复` and a `providerRetryAfterMs` long enough for the
runtime to stop retrying. The pause is 45 s plus up to 3 s jitter, raised to the largest `Retry-After` hint and clamped
to 15–120 s. Any successful call clears the breaker immediately; otherwise it expires on its own. The UI shows the
countdown at the top of the settings page. This is a brake, not extra quota — adding keys or changing models still
does not change the exit IP.

## Models

Built-in hosted models (prices in credits per 1M tokens; `cached` is cached input):

| Model | Input | Cached input | Output | Context | Modalities |
| --- | --- | --- | --- | --- | --- |
| `glm-5.2` | 1.40 | 0.26 | 4.40 | 786432 | text |
| `qwen-SEA-LION-v5-397b-a17b-plus` | 0.55 | 0.23 | 3.50 | 262144 | text, image |
| `qwen3.5-397b` | 0.55 | 0.23 | 3.50 | 131072 | text, image |
| `deepseek-v4.1-flash-1017` | 0.30 | 0.006 | 1.20 | 1048576 | text, image |
| `glm-5.3-flash` | 0.15 | 0.03 | 0.50 | 1048576 | text, image |
| `gemma-4-31b-it` | 0.09 | 0.05 | 0.34 | 256000 | text, image |
| `nemotron-SEA-LION-v4.8-120b-a12b` | 0.08 | 0.016 | 0.45 | 262144 | text |
| `gemma-4-26b-a4b-it` | 0.077 | 0.043 | 0.26 | 256000 | text, image |
| `qwen4-35b-a3b` | 0.06 | 0.003 | 0.36 | 1048576 | text, image |

Refresh the catalog to pick up models Adaption adds later. Prices are copied from Adaption's documentation and are only
used for the local estimate.

The settings page splits the pool into three tabs — 账号 (accounts), 模型 (models) and 设置 (settings) — and shows the
same `context · multiplier` suffix next to every model name. The **账号检测** toolbar at the top of the accounts tab
checks every enabled account (model list only, no credits); the **模型检测** toolbar at the top of the models tab tests
the selected model or all models (a minimal chat request each, at most 8 tokens). Progress is shown in the toolbar and
every result appears directly in the matching account or model card. Runtime errors are shown as concise Chinese
summaries — e.g. `触发限流，请稍后重试`, `额度用尽，请充值或更换账号`, `API Key 无效或已失效` — instead of raw upstream
wording. **设置 → 上下文大小上限** is the `contextWindowK` cap; it defaults to 4096 (the maximum), so every model uses
its full context window.

## Proxy node pool (sing-box)

Optional per-account egress through proxy nodes, managed in **Settings → Adaption → Proxy**.

- **Subscription** — fetched with user agent `sing-box 1.14.13` (native sing-box JSON). Only node outbounds are kept
  (`vless` / `vmess` / `hysteria2` / `tuic` / `trojan` / `anytls` / `shadowsocks` …); groups, rules, DNS and inbounds
  are dropped. A node keeps its display name and gets an internal id `n0…nN` that may change between refreshes. Nodes
  are matched across refreshes by a stable fingerprint (name + type + connection fields), so re-ordered or re-numbered
  nodes keep their enabled / test state, duplicate entries are dropped, and nodes you deleted are skipped even when the
  subscription lists them again. The subscription URL is saved with the `secret` role; the status API only reports its
  host.
  **vmess TLS auto-fix**: sing-box supports vmess, but some subscriptions ship vmess nodes with `tls.enabled: true`
  while the server only speaks plaintext ws. On every fetch such vmess nodes are probed with a TLS handshake; when the
  server clearly answers in plaintext the TLS flag is dropped (and the node's old test result is cleared so it is
  re-tested). Timeouts and real TLS servers are left untouched. The count is shown after a fetch.
- **Core** — sing-box `v1.14.13` is pinned. On first use the platform archive is downloaded from GitHub or — when
  GitHub itself is unreachable — from a built-in mirror list (`gh-proxy.com`, `ghproxy.net`, `ghfast.top`, `gh.llkk.cc`)
  ranked by a 64 KB range-probe speed test; the fastest reachable source wins, each candidate is SHA-256 checked (see
  `CORE_ASSETS` in `proxy.js`), and the winner is unpacked to `~/.dsh/adaption-connect/bin/sing-box(.exe)`;
  `proxyCorePath` can point at an existing binary instead. The generated config has one `mixed` inbound per enabled node on `127.0.0.1` with a
  random port, one route rule per inbound to that node, `direct` as the final outbound, and local DNS. `sing-box check`
  runs before start; the core log is `~/.dsh/adaption-connect/sing-box/sing-box.log`.
- **Binding** — every active API key (enabled account with a non-empty key) gets one node. Bindings are sticky: an
  account keeps its node while it is still enabled and healthy. A new or lost binding takes the fastest free usable
  node by `latencyMs` (ties follow subscription order). Accounts left without a node go direct to Adaption. When the
  number of usable nodes is below the number of active APIs the Proxy tab shows a "节点不足" banner with usable /
  active / missing counts; the banner clears once enough nodes are usable again. **Precheck** — when a previously
  disabled account is re-enabled (or a new account is added while the proxy is on), the plugin first probes its bound
  node and, on failure, tries the other enabled nodes (usable first, then by latency) and rebinds the account; when no
  enabled node passes, the account goes direct (native IP) and the Proxy tab shows a dismissible warning banner.
- **Requests** — with proxy mode on and a usable node for the account, `model.baseUrl` points at the plugin's local
  relay `http://127.0.0.1:<relayPort>/p/<token>/<accountId>/v1`. The relay opens a CONNECT tunnel through that node's
  sing-box inbound and streams (SSE) to `https://api.prod.adaptionlabs.ai/api/v1`. Without a usable node the request
  falls back to the direct endpoint. The relay token is random per process and the relay only listens on 127.0.0.1.
- **Health checks** — the periodic check every `proxyCheckMinutes` (default 10, 1–1440) only tests the nodes currently
  bound to active APIs: CONNECT through the node's inbound, then
  `GET https://api.prod.adaptionlabs.ai/api/v1/models?type=hosted` (no API key; any HTTP status counts as reachable).
  The manual 测速 button tests **all** nodes, enabled or not — nodes without a main inbound are tested through a
  temporary sing-box instance that is started once per run and torn down afterwards (concurrency 8, timeout 8 s,
  latency recorded). An enabled node needs **two consecutive failures** to be auto-disabled (shown as 已停用（失效）);
  a single failure only marks it unusable until a later check passes, and a success clears the failure count. If the
  account's node dies mid-use, the precheck rebinds it to another usable node, and when no enabled node passes the
  account goes direct with a dismissible warning banner on the Proxy tab. Enabling or disabling a node regenerates the
  config, restarts the core and re-tests the changed nodes.
- **Proxy tab** — subscription field (masked input), save & fetch / fetch again, enable toggle, check interval, custom
  core path, core status badge with install / restart / stop, alert banner and the active-API binding list.
  Accounts and nodes currently carrying live requests show a green "使用中" badge and the accounts header shows
  `正在使用 N / M`; binding chips highlight the ones in use right now.
  Node list: filter chips with live counts (all / enabled / usable / failed / untested / disabled), a name-or-type
  search box, and a selection toolbar (selected count, enable selected, disable selected, delete selected with a
  two-click confirm — disabled while a test is running — select visible, clear).
  Select nodes by clicking a row (Ctrl/⌘ toggles, Shift extends a range) or by dragging a marquee rectangle across the
  list. Enable/disable-one still uses the per-row checkbox; a selection is applied in one batch (`proxy.setNodes`) with
  a single config rebuild. Status is polled every 2.5 s.
- **Deleted nodes** — deleting persists by fingerprint: a re-subscribe never pulls the same node back. Deleted nodes
  are listed in a dedicated card with per-node and restore-all buttons (restored nodes start disabled and keep no test
  state); the deleted list is capped at 500 entries.
- **Files** — `~/.dsh/adaption-connect/proxy.json` (nodes, enabled flags, latency, assignments, alert, deleted
  fingerprints, direct-fallback notice; mode 0600),
  `~/.dsh/adaption-connect/sing-box/config.json`, `~/.dsh/adaption-connect/sing-box/sing-box.log`,
  `~/.dsh/adaption-connect/bin/sing-box.exe` (Windows).
- **Actions** — `proxy.save`, `proxy.refresh`, `proxy.test`, `proxy.toggleNode`, `proxy.setNodes`, `proxy.enableAll`,
  `proxy.disableAll`, `proxy.deleteNodes`, `proxy.restoreNodes`, `proxy.clearNotice`, `proxy.installCore`, `proxy.start`,
  `proxy.restart`, `proxy.stop`.

## Troubleshooting

- **`429 Inference rate limit reached for this user`** — Adaption rejects very large `max_output_tokens` (262144 and up)
  independently of your real traffic. The adapter caps output budgets at 131072 tokens; if the error persists, check any
  proxy in front of DSH that rewrites request bodies.
- **`402` / account cooling down** — the key's credits are exhausted; top up or add another key. The pool keeps using the
  remaining accounts.
- **`401` / `403`** — the key is invalid or has been revoked; the account is marked as failed until you reset it.
- **No models in the picker** — add at least one account, press **Refresh models**, then reload the model picker.
- **Reasoning depth ignored** — Adaption answers 400 when a model does not support the requested `reasoning_effort`.
  DeepSeek models only offer `low / medium / high`; `off` sends no effort at all.
- **Proxy core fails to download** — the pinned release is fetched from GitHub (`CORE_ASSETS` in `proxy.js`). Behind a
  restricted network, download sing-box `1.14.13` manually and set `proxyCorePath` in **Settings → Adaption → Proxy**.
- **Proxy tab shows "节点不足"** — the number of enabled + healthy nodes is below the number of active API keys: test the
  enabled nodes, enable more nodes, or disable unused accounts. Accounts without a node silently go direct.

## Files

- `index.js` — host half: the `adaption` `LlmAdapter`, the key pool, settings migration, HTTP routes
  - `GET /plugins/dsh-adaption-connect/status`
  - `POST /plugins/dsh-adaption-connect/action` (`add` / `remove` / `update` / `reset` / `resetUsage` / `settings` /
    `refresh` / `probe` / `addBulk` / `probeAll` / `probeAllModels` / `importCredential` / `revealKeys`)
- `client.js` — browser half: the **Settings → Adaption** section
- `proxy.js` — proxy node pool: subscription parsing, sing-box config generation, core management, local relay,
  health checks and per-account binding
- `test/proxy.test.mjs` — `node --test` suite for the proxy module (subscription filtering, config, ordering, binding,
  zip extraction, forward/stream through a CONNECT proxy)
- `cordis.patch.yml` — bundle load patch
- `locale/*.json` — plugin metadata (title / description)
- `icon.svg` — plugin icon

## License

[MIT](LICENSE)

---

## 中文说明

把多个 **Adaption** API Key 组成一个模型提供方 `adaption`：额度用尽、限流或 Key 失效时自动换到下一个账号；在设置页里管理账号、策略、模型列表和可用性检测。

### 安装

```sh
dsh plugin --profile desktop add github:ssfly33/dsh-adaption-connect
```

安装后重启 DSH，然后打开 **设置 → Adaption** 添加 Key（或 **设置 → 模型** 选择 `adaption`）。

### 使用

1. 在 **设置 → Adaption** 填入 API Key（可命名、可填充值额度），点「添加并检测」，成功后会显示找到的模型数。
2. 点「刷新模型列表」，然后在聊天界面的模型选择器里选择 `Adaption` 下的模型。
3. 选号与分配：`fill-first`（默认；同一会话内沿用已分配账号，用尽或失败后换下一个）或 `round-robin`（同一会话内首个请求按 LRU 选号，之后每次成功后切换到下一个账号）。“负载均衡”不再是独立模式，而是内置的 LRU 分配：新会话、子智能体，以及会话内切换模型后的首次请求，都会自动选最久未使用的可用 Key（从未用过的最优先，时间相同按列表顺序），选定即计时，所以连续开启的会话和子智能体会分散到不同 Key。绑定按“会话+模型”保留 24 小时（顺序模式下沿用绑定；轮询模式下只用它做首次 LRU 选号，之后按成功轮换）；子智能体不再继承父会话账号。所有账号都在冷却时，会等最早解冻的那个并重试一次。旧配置里的 `least-used` 自动迁移为 `round-robin`。
4. 批量操作：在「批量导入」框里每行粘贴一个 Key（空白行与重复 Key 自动跳过）；「显示完整 Key」用于查看/复制已保存的 Key。原「诊断」标签页已移除：账号 tab 顶部的「检测全部账号」只请求模型列表（不消耗 credits），模型 tab 顶部的「检测模型 / 检测全部模型」会发送最小对话请求（最多 8 tokens，消耗少量 credits）；进度显示在顶部工具栏，结果直接显示在对应的账号或模型卡片中。
5. 思考深度：托管模型向 DSH 暴露 `off / minimal / low / medium / high / xhigh / max`，映射为 Adaption 的 `reasoning_effort`；可设「默认思考深度」，选 `auto` 时不发该字段。
6. 平滑请求（可选，默认关闭）：在「设置 → 平滑请求」开启后，限制同时在途的流式请求数（最大并发，默认 2，范围 1–8），并让相邻上游请求启动至少间隔指定毫秒（默认 300，范围 0–5000）。适合削峰、避免突发请求触发限流；开启期间切片由本机排队完成。
7. 代理节点池（可选，默认关闭）：在 **设置 → Adaption → 代理** 页签里配置，详见下文「代理节点池（sing-box）」。

### 代理节点池（sing-box）

- **订阅**：按 UA `sing-box 1.14.13` 拉取原生 sing-box JSON，只保留节点 outbound（vless / vmess / hysteria2 / tuic / trojan / anytls / shadowsocks 等），丢掉分组、规则、DNS 和入站；节点保留原始显示名，内部 id 为 `n0…nN`（两次拉取之间可能变化）。节点按稳定指纹（名称 + 类型 + 连接字段）跨拉取匹配：顺序变化、编号变化都不影响已保存的启用/测速状态，重复条目只保留第一个，已删除的节点即使订阅里再次出现也会被跳过。订阅链接以 `secret` 角色保存在 DSH 设置里，状态接口只回显主机名。**vmess TLS 自动修正**：sing-box 本身支持 vmess，但有些订阅给 vmess 节点标了 `tls.enabled: true` 而服务器实际只说明文 ws。每次拉取时会用一次 TLS 握手探测这些 vmess 节点：若服务器明确以明文回应（wrong version number / WRONG_VERSION_NUMBER 等），就关掉该节点的 TLS 标记并清掉旧的测速结果（会重新测速）；超时、网络错误或握手成功的节点不动。拉取完成后的提示会显示修正了多少个。
- **内核**：固定 sing-box `v1.14.13`。首次使用时先并行测速（每个源取前 64KB 计时），从 GitHub 与内置镜像列表（`gh-proxy.com`、`ghproxy.net`、`ghfast.top`、`gh.llkk.cc`）里挑最快的可达源下载，逐源校验 SHA-256（见 `proxy.js` 的 `CORE_ASSETS`），成功后解压到 `~/.dsh/adaption-connect/bin/sing-box(.exe)`；也可用「自定义 sing-box 路径」指向本机已有内核。生成的配置只包含每个启用节点一个 `mixed` 入站（`127.0.0.1` 随机端口）、每个入站一条到对应节点的路由规则、`final=direct` 与本地 DNS；启动前先跑 `sing-box check`，日志写到 `~/.dsh/adaption-connect/sing-box/sing-box.log`。
- **绑定**：每个活跃 API Key（已启用且填了 Key 的账号）对应一个节点。粘性绑定：账号只要原节点仍「启用且可用」就保留；新账号或原节点失效时，按延迟从低到高取最快的空闲可用节点（并列按订阅原序）；空闲节点不足的账号直连 Adaption。可用节点数少于活跃 API 数时，代理页签显示「节点不足」告警横幅（列出可用数、活跃数和缺少数），补足可用节点后自动消失。**启用预检**：账号从停用变为启用、或代理开启时新添加账号，会先测绑定的节点，不通就按「可用优先、延迟升序」逐个试其它已启用节点并换绑；全部不通则回退直连（原生 IP），并在代理页签显示可关闭的告警横幅。
- **请求路径**：启用代理且该账号有可用节点时，请求的 `baseUrl` 指向插件内的本地 relay（`http://127.0.0.1:<随机端口>/p/<随机 token>/<accountId>/v1`）。relay 经该账号节点的 sing-box 入站用 CONNECT 隧道把请求流式（SSE）转发到 `https://api.prod.adaptionlabs.ai/api/v1`。没有可用节点（未启用 / 内核未运行 / 节点失效）时自动回退为直连。relay 的 token 每个进程随机生成，且只监听 `127.0.0.1`。
- **定时检测**：默认每 10 分钟（`proxyCheckMinutes`，1–1440）只检测当前绑定给活跃 API 的节点：经节点入站 CONNECT 后 `GET /api/v1/models?type=hosted`（不带 Key），有任意 HTTP 响应即算可达。手动「测速」按钮则测试**所有**节点（含未启用）：没有主入站的节点会通过一次性的临时 sing-box 实例测速（每轮只起一次，测完即关，并发 8、超时 8 秒，记录延迟）。已启用节点要**连续失败 2 次**才会自动停用（显示为「已停用（失效）」）；单次失败只标记为不可用，等下次检测恢复，成功一次即清零失败计数。使用中节点失效时预检会自动换绑到其它可用节点；所有已启用节点都不通时回退直连并在代理页签提示。勾选启用/停用节点会重建配置并重启内核，然后重新测速。
- **代理页签**：订阅（密码框，回显只显示主机）、保存并拉取 / 重新拉取、启用代理、检测间隔（分钟）、自定义内核路径、内核状态与安装/重启/停止、告警横幅、活跃 API 绑定列表。正在承载请求的账号和节点会显示绿色「使用中」徽标，账号页头部显示「正在使用 N / M」，绑定为使用中的高亮显示。节点区：带实时计数的筛选胶囊（全部 / 已启用 / 可用 / 失败 / 未测 / 已停用）、按名称或类型搜索的搜索框，以及选择工具条（已选数量、启用所选、停用所选、删除所选（二次点击确认，测速进行时禁用）、全选可见、清空选择）。选中节点的方式：点击行（Ctrl/⌘ 切换，Shift 连选），或在列表内拖动鼠标画框框选；行内复选框仍然是单独启用/停用。对所选节点点启用/停用会以一次批量操作（`proxy.setNodes`）生效，只重建一次配置。状态每 2.5 秒轮询一次。
- **文件**：`~/.dsh/adaption-connect/proxy.json`（节点、启用、延迟、绑定、告警、已删除节点指纹、直连回退提示；权限 0600）、`~/.dsh/adaption-connect/sing-box/config.json`、`~/.dsh/adaption-connect/sing-box/sing-box.log`、`~/.dsh/adaption-connect/bin/sing-box.exe`。
- **已删除节点**：删除按指纹持久生效——重新订阅不会拉回相同节点。已删除节点单独一张卡片展示，支持逐个恢复和全部恢复（恢复后为停用状态、不带测速结果）；最多保留 500 条。
- **新增动作**：`proxy.save`、`proxy.refresh`、`proxy.test`、`proxy.toggleNode`、`proxy.setNodes`、`proxy.enableAll`、`proxy.disableAll`、`proxy.deleteNodes`、`proxy.restoreNodes`、`proxy.clearNotice`、`proxy.installCore`、`proxy.start`、`proxy.restart`、`proxy.stop`。
- **常见问题**：内核下载失败时（需访问 GitHub），可手动下载 sing-box `1.14.13` 并把路径填到「自定义 sing-box 路径」；出现「节点不足」时先测速、多启用一些节点，或停用不用的账号；没有节点的账号会自动直连。

### 限流与账号切换

- 命中 429 的账号会冷却 `max(Retry-After, 60 秒)`，同一会话的下一次请求自动换到下一个可用账号；会话内换模型时，新模型按内置 LRU 重新选号（旧模型的绑定仍保留）。
- 共享限流熔断：20 秒内若有 2 个不同 Key（2 个账号的池）或 3 个不同 Key（更大的池）各自收到 429，插件判定为疑似共享/IP 限流并暂停整个池子的轮换：新请求不再逐个试 Key，而是立即返回「疑似共享/IP 限流，已暂停轮换，约 N 秒后自动恢复」。停顿时长为 45 秒（外加最多 3 秒抖动；若上游给了更长的 Retry-After 则以它为准，范围 15–120 秒）；任一请求成功或时间到期即自动解除。限流状态与倒计时会显示在设置页顶部。这只是刹车（避免无谓地撞限流），不会增加额度。
- Key 和模型的切换都不改变出口 IP。若 Adaption 按 IP 或跨 Key 的共享额度限流（例如多个不同 Key 在几分钟内先后 429），等冷却或更换出口网络才有效，单纯加 Key / 换模型无法绕过。

### 错误提示

运行中出现的错误会以简洁中文摘要显示，例如「触发限流，请稍后重试」「额度用尽，请充值或更换账号」「API Key 无效或已失效」「请求超时，请稍后重试」，不再直接展示上游的英文原始报错。

### 用量说明

Adaption 没有余额查询接口，页面上的「消耗估算 / 剩余估算」是按公开单价（credits / 1M tokens，缓存输入单独计价）乘本地 token 统计得出的，仅供参考，不是官方余额。

### 本地存储

- 账号、策略、模型列表保存在 DSH 设置中（profile 的 `cordis.patch.yml` 该插件条目下），API Key 以 `secret` 角色保存。
- 用量与健康状态保存在 `~/.dsh/adaption-connect/state.json`（权限 0600）。

从旧版本 `dsh-adaption-pool` 升级时，插件会读取旧的设置命名空间与 `~/.dsh/adaption-pool/state.json` 并迁移到新位置。
