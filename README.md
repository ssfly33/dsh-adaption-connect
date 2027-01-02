# dsh-adaption-connect

An [Adaption](https://adaptionlabs.ai) provider for **DeepSeek Harness (DSH)**. It puts any number of Adaption API keys
behind one model provider (`adaption`) and fails over automatically when a key runs out of credits, hits a rate limit,
is rejected, or the upstream is down.

[中文说明](#中文说明) · [Install](#install) · [Configuration](#configuration) · [How failover works](#how-failover-works) · [Models](#models) · [Troubleshooting](#troubleshooting)

## Features

- **Key pool** — add as many Adaption keys (`pt_live_…`) as you like. A request moves to the next usable account when the
  current one is exhausted (quota), rate limited, rejected (auth), or failing. A pool that is already streaming output
  never retries, so no duplicated content is produced.
- **Selection strategy** — `fill-first` (use the first account until it is exhausted or fails; default) or `round-robin`
  (advance after every successful request). When every account is cooling down, the pool waits for the nearest one to
  thaw (bounded) and retries once.
- **Session affinity** — one conversation (subagents follow their parent session) keeps the account it was last
  assigned to for 24 h; new conversations advance the rotation. Affinity disables itself automatically under the
  `least-used` strategy.
- **Bulk import & batch probes** — paste one key per line to add many accounts at once; "Probe all accounts" and
  "Probe all models" run in the background with live progress; "Show full keys" reveals the stored keys for copying.
- **Runtime retry cooperation** — when DSH's retry layer is active, the adapter advertises a scaled retry budget
  (8–24 re-entries, 300 ms → 5 s backoff) and clamps upstream `Retry-After` hints, so short blips retry quickly while
  long cooldowns surface to the model immediately instead of burning retries.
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
| `strategy` | `fill-first` | `fill-first`, `round-robin` or `least-used`. |
| `defaultEffort` | `auto` | Default reasoning depth (`auto` = omit `reasoning_effort`). |
| `quotaCooldownMinutes` | `30` | How long an account is skipped after its credits are exhausted (402/quota). |
| `contextWindowK` | `4096` | Context size cap reported for Adaption models, in K tokens (the largest allowed; each model uses the smaller of this and its own maximum, so with the default every model gets its full window). |
| `models` | `[]` | Catalog last fetched from Adaption; empty means the built-in list. |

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

## Files

- `index.js` — host half: the `adaption` `LlmAdapter`, the key pool, settings migration, HTTP routes
  - `GET /plugins/dsh-adaption-connect/status`
  - `POST /plugins/dsh-adaption-connect/action` (`add` / `remove` / `update` / `reset` / `resetUsage` / `settings` /
    `refresh` / `probe` / `addBulk` / `probeAll` / `probeAllModels` / `importCredential` / `revealKeys`)
- `client.js` — browser half: the **Settings → Adaption** section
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
3. 选号策略：`fill-first`（默认，先用第一个直到用尽或失败）、`round-robin`（每次成功后换下一个）或 `least-used`（优先选最近一分钟请求最少、消耗最少的账号）。所有账号都在冷却时，会等最早解冻的那个并重试一次。同一会话（含子代理）默认 24 小时内保持上次成功的账号，新会话才推进轮换。
4. 批量操作：在「批量导入」框里每行粘贴一个 Key（空白行与重复 Key 自动跳过）；「显示完整 Key」用于查看/复制已保存的 Key。原「诊断」标签页已移除：账号 tab 顶部的「检测全部账号」只请求模型列表（不消耗 credits），模型 tab 顶部的「检测模型 / 检测全部模型」会发送最小对话请求（最多 8 tokens，消耗少量 credits）；进度显示在顶部工具栏，结果直接显示在对应的账号或模型卡片中。
5. 思考深度：托管模型向 DSH 暴露 `off / minimal / low / medium / high / xhigh / max`，映射为 Adaption 的 `reasoning_effort`；可设「默认思考深度」，选 `auto` 时不发该字段。

### 错误提示

运行中出现的错误会以简洁中文摘要显示，例如「触发限流，请稍后重试」「额度用尽，请充值或更换账号」「API Key 无效或已失效」「请求超时，请稍后重试」，不再直接展示上游的英文原始报错。

### 用量说明

Adaption 没有余额查询接口，页面上的「消耗估算 / 剩余估算」是按公开单价（credits / 1M tokens，缓存输入单独计价）乘本地 token 统计得出的，仅供参考，不是官方余额。

### 本地存储

- 账号、策略、模型列表保存在 DSH 设置中（profile 的 `cordis.patch.yml` 该插件条目下），API Key 以 `secret` 角色保存。
- 用量与健康状态保存在 `~/.dsh/adaption-connect/state.json`（权限 0600）。

从旧版本 `dsh-adaption-pool` 升级时，插件会读取旧的设置命名空间与 `~/.dsh/adaption-pool/state.json` 并迁移到新位置。
