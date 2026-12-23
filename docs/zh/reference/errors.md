---
title: 错误处理
description: 处理 ZooworkError、选择安全的重试方式，并正确使用幂等键。
source: /en/reference/errors
source_hash: b54d72ea4204ce1a840914d8dc5e7d346a45c4fbc517fe70761a49f898884466
---

# 错误与重试

只要 API 返回非 2xx 状态，每个 SDK 方法都会抛出 `ZooworkError`。这一页讲清楚三件事：catch 什么、按什么分支、什么东西可以安全地发两次。

## `ZooworkError`

```ts
class ZooworkError extends Error {
  name: 'ZooworkError'
  status: number
  message: string
  type?: string
}
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `status` | `number` | HTTP 状态码。一定有值。 |
| `message` | `string` | 从响应体里取出的人类可读文本；响应体里没有时是 `HTTP <status>`。**只给人和日志看。** |
| `type` | `string \| undefined` | 错误信封里的机器可读代码。**这才是你该拿来做分支的字段** ——在它存在的时候。 |
| `code` | `string \| undefined` | TypeScript SDK 0.15.0+ 和 Python SDK 0.10.0+。错误 body 的顶层 `code`，从整个 body 中读取。body 同时有 `error.type` 时，`type` 保存的是它；见 [Vault 错误](#vault-errors)。 |

```ts
import { ZooworkError } from '@zoowork-ai/sdk'

try {
  await client.createSession(agentId, { initial_events: [{ type: 'user.message', content: 'hi' }] })
} catch (e) {
  if (e instanceof ZooworkError) {
    console.error(e.status, e.type, e.message)
  }
}
```

`ZooworkError` 是一个真正的 class，所以 `instanceof` 能用。读 `.status` 或 `.type` 之前先用它收窄类型——网络故障、DNS 错误、被 abort 的请求，冒出来的是运行时自己的 `TypeError` 或 `AbortError`，不是 `ZooworkError`。唯一的例外是 `waitUntilRunning()`：它在本地自己合成 `ZooworkError`——预算耗尽是 `408` / `'timeout'`，被 abort 是 `0` / `'aborted'`。这两个服务端一个都不发，而且底下那次 abort 的 `DOMException` 不会漏出来。

## 匹配 `error.type`，永远不要解析报错文本

报错文本不属于契约。它是写给看日志的人的，API 和网关给的文本不一样，而且随时可能改。

```ts
// Wrong. Breaks the first time someone rewords the string.
if (e.message.includes('not running')) await client.startAgent(agentId)

// Right.
if (e instanceof ZooworkError && e.type === 'agent_not_running') await client.startAgent(agentId)
```

唯一要补的一句，也正是下一节的内容：`type` 不是永远都有。

## 两套错误信封

你的请求会先经过一个网关，它认证你的 key 并把你限定在你的组织范围内，然后才到达 API。**两者都可能产生错误，而且各用各的信封。**

**runtime 的 500 以下响应会转发，5xx 失败会归一化。** runtime 5xx 会变成 gateway HTTP 502，code 为 `agent.runtime_error`。认证和 scope 检查也可能在转发前失败。常见的 runtime 409 响应是：

```json
{ "error": { "type": "agent_not_running", "message": "agent is not running" } }
```

**网关对认证和租户相关的失败使用自己的信封**。这些检查在转发请求之前完成。无效 API key 返回 `401 platform.api_key_invalid`。缺少或不受支持的 Bearer credential 可以返回 `401 service_token.required`。

API 这一侧本身就分两族，不是一族。session、定时任务、environment 返回 `{ error: { type, message } }`，代码不带点（`agent_not_running`、`session_archived`）；agent 这一族返回 `{ code, detail }`，代码带点（`service_api.not_found`）。两种最后都落到 `ZooworkError` 上，而且代码原样保留——SDK 不会替它们发明一套统一词表——所以在用 `===` 比较 type 之前，先看下面 `not_found` 那一行。

还有第三个来源，比这两者都更早响应：API 前面的网络边缘层。它会拒绝 Python 内置 `urllib` 的默认 User-Agent（`Python-urllib/3.x`），返回 `403` 和纯文本响应体 `error code: 1010`，这时还没有检查你的 key。这不是 API key 的问题。SDK、curl、`requests`、`httpx` 和 Node `fetch` 不受影响。如果用 `urllib` 调用 API，请显式设置 `User-Agent` header。

::: warning `type` 可能是 `undefined`
两种情况会让你完全拿不到 type：

1. 任何非 JSON 的错误响应体——中间层返回的 HTML 错误页、空响应体、代理超时。SDK 会保留一条干净的 `HTTP <status>` 文本，没有 type。
2. **SSE 建连时的非 JSON 错误。** `streamEvents()` 与普通 HTTP 共用错误解析器；JSON 信封中的 `type` 会保留，不是所有流错误都没有 type。响应还可能包含 `requestId`、`contentType`、`bodySnippet`、`cfRay` 和 `retryable` 取证信息。网络中断则可能直接抛运行时错误。

所以除了 `type`，也要按 `status` 分支，并且永远留一条只看 `status` 的兜底分支。
:::

```ts
if (e instanceof ZooworkError) {
  if (e.type === 'agent_not_running') { /* specific */ }
  else if (e.status === 401)          { /* auth, whichever envelope produced it */ }
  else if (e.status === 404)          { /* missing or not yours */ }
  else                                { throw e }
}
```

还有一个怪点值得知道：`ZooworkError` 有可能带着 **2xx** 状态。如果一个成功的响应回来时响应体不是合法 JSON，SDK 会抛 `ZooworkError(res.status, 'non-JSON response: <path>')`。不要在 catch 块里假设 `status >= 400`。

## 常见 error type

| `type` | HTTP | 原因 | 怎么办 |
|---|---:|---|---|
| `agent_not_running` | 409 | 对一个 `status.desired_state` 不是 `running` 的 agent 调 `createSession()` 或 `postEvents()`。新创建的 agent 是停止的，你自己停掉的也一样。 | 调 `startAgent()`，轮询 `status.desired_state` 直到它是 `running`，再重试。永远不要轮询 `actual_state`。 |
| `active_config_changed` | 409 | Agent 更新中的 `expected_config_version` 与当前版本不匹配，配置保持不变。 | 重新读取 Agent，根据当前配置计算改动后，再用新版本重试。 |
| `model_not_selectable` | 409 | create 或 update 选择了一个仍保留给已有引用、但不再接受新选择的模型目录条目。 | 重新调用 `listModels()`，选择 `selectable` 不为 `false` 的条目；目录提供 `expired_fallback_to` 时使用它。不要原样重试同一个 alias。 |
| `not_found` / `service_api.not_found` | 404 | 未知或已删除的 Agent、Session ID，或者资源不在 key 的组织、Project 或 owner 范围内。Agent 路由使用 `service_api.not_found`；Session 和 Schedule 路由可能使用 `not_found`。 | 匹配两种拼写，或按 `status === 404` 处理。404 不能证明资源已删除。保存创建的 ID，并使用对应范围的 key。 |
| `idempotency_conflict` | 409 | 同一个 `Idempotency-Key` 在 `createAgent()` 上被重放，但带的是**不同的** body。同 key 同 body 是重放，返回第一次的结果。 | 换一个新 key，或者把原来的 body 发过去。key 要从你自己系统里稳定的东西派生。 |
| `invalid_request` | 400 | 格式错误或被拒绝的请求体：读取时缺选择器、skill 版本固定到一个还没 ready 的版本、runtime 无法解析的 `tool_policy`、`tz` 无法识别或表达式无法被调度器解析的 schedule。 | 改请求。原样重试会一模一样地失败。 |
| *（可能没有 type）* | 404 | `putAgentSkill()` 使用未知 Skill ID，或 Skill 不在 key 的可见范围内。 | 按 `status === 404` 分支，因为这个响应可能省略 `type`。检查 Skill 的可见范围；见 [Skills](../build/skills.md)。 |

### 更多 400

`updateAgent()` 在 body 里出现 `skills`、`credentials` 或任何未知字段时返回 **400**。skill 走 `putAgentSkill()`；credential 不通过 `updateAgent()` 配置。

所有会渲染 Agent 配置的写入——创建、`updateAgent()`、`putAgentSkill()` 和 `deleteAgentSkill()`——在 `tool_policy.rules`、`afterRules`、`loopDetection` 或 `asyncCompletion` 无法解析时返回 **400** `invalid_request`，并且不保存新的 `config_version`。错误消息给出字段路径和原因，例如 `tool_policy.rules must be an array with at most 64 entries`。用 `updateAgent()` 发送修正后的 `tool_policy`；具体检查项见[工具](../build/tools.md#恢复默认工具面)。

有两种创建期的拒绝带的是自己更窄的 type，而不是 `invalid_request`：`persona.docs` 条目取名 `MEMORY.md` 或落在保留的 `memory/` 命名空间下时是 `invalid_persona_doc_name`，body 里带 `sandbox.template` 字段时是 `sandbox_template_deprecated`。操作上它们和任何别的 400 一样：改 body，不要重试。

这两种错误都是 HTTP 400。响应包含较窄的 `type` 时可以使用它，同时保留按 status 处理的 fallback。

五种被接受的事件类型之外的事件，`postEvents()` 一律以 **400** 拒绝——见[事件与流式](../build/events.md)。响应可能省略 `error.type`，因此 `postEvents()` 的失败需要按 `status === 400` 分支，并把它当作编程错误而不是瞬时故障：事件结构不正确，原样重试不会改变结果。

### 其他 error type

响应包含 `type` 时，可以使用下面的值；同时保留前文所说的 HTTP status fallback。

| `type` | HTTP | 含义 |
|---|---:|---|
| `forbidden` | 403 | 一个能被识别的凭证用在了错误的接口面上，或者认证之后被策略拒绝。 |
| `conflict` | 409 | 通用的状态冲突；重新读一次资源。 |
| `database_conflict` | 409 | 请求和并发请求争用数据库锁时失败，它的事务已回滚，但请求中更早的步骤可能已经生效。先重新读取资源状态，再决定是否重试。 |
| `agent_lifecycle_operation_in_progress` | 409 | 这个 Agent 上还有另一个生命周期操作在进行。Agent 的第一个沙箱正在创建时，用 `updateAgent()` 修改 Environment 会得到它。等该操作结束后重试。 |
| `platform_credentials_required` | 409 | 在平台凭证存在之前就尝试启动 agent。网关会替你代种这些凭证。 |
| `runtime_credential_unavailable` | 409 | `startAgent()` 没有找到该 Agent 可用的 runtime credential，例如它已被撤销。原样重试不能解决；请创建替代的 Agent，或联系 ZooWork 支持。 |
| `payload_too_large` | 413 | 请求体或 skill 负载超限。 |
| `quota_exceeded` | 429 | 频率或数量超限。 |
| `internal_error` | 500 | 服务端故障。读操作退避后重试；写操作先对账。 |
| `agent.runtime_error` | 502 | runtime 依赖返回 server failure。读取可 backoff 后重试；写入需先核对结果。 |

## Platform 与 Usage 错误

同时检查 HTTP status 和 code。runtime credential 或 billing 前置条件未满足时，原样重试无法解决。

| Code | HTTP | 操作 |
|---|---:|---|
| `service_token.required` | 401 | 传入受支持的 Bearer credential。 |
| `platform.api_key_invalid` | 401 | 检查 secret、撤销状态、组织、Project 和 owner 状态。 |
| `platform.authentication_unavailable` | 503 | 认证依赖不可用，稍后重试。 |
| `platform.key_credentials_not_bound` | Agent 创建时为 409 | 请组织 owner 登录 Platform，创建替代 key 并更新应用。见 [Authentication](../get-started/authentication.md#替换或撤销-key)。 |
| `platform.billing_not_ready` | 409 | 登录 Platform，等待组织 billing 设置完成。失败时选择 **Retry billing setup**。不能仅凭这个 code 判断余额不足。 |
| `platform.runtime_credentials_unavailable` | 503 | runtime credential 依赖不可用，或者同一个组织的另一个请求正在同时读取组织的 runtime credential。同一组织内并行调用 `createAgent()` 会触发它，即使用的是不同的 key 或 Project。此时没有创建 Agent。请在组织范围内逐个创建 Agent，并用相同的 `Idempotency-Key` 和 body 退避重试。 |
| `platform.billing_account_conflict` | 409 | 组织的 billing 账户需要对账。请联系 ZooWork 支持，重试不能解决。 |
| `platform.billing_unavailable` | 502 | 稍后 backoff 重试读取余额，不要当作余额为零。 |
| `balance.access_denied` | 403 | key 所属的组织或 owner 已不再有效。 |
| `platform.billing_storage_unavailable` | 503 | 稍后 backoff 重试 Usage 或余额读取。 |
| `usage.access_denied` | 403 | 只查询 key Usage scope 内的数据。 |
| `usage.snapshot_expired` | 409 | 发起新的 Usage 查询。 |
| `usage.invalid_query` | 400 | 修正无效 timezone 等查询错误。 |
| *可能缺失* | 422 | Usage 的参数校验可能返回 `detail` 数组，没有业务 error type，例如不支持的 range 或越界的 per_page。修正参数，不要原样重试。 |
| `usage.busy` | 429 | 读取请求 backoff 后重试。 |
| `usage.unavailable` | 503 | 稍后重试，不要把不完整响应当成零消耗。 |

见 [Authentication](../get-started/authentication.md) 和 [Usage 与余额](./usage.md)。诊断用的 request ID 是可选值，公共 gateway 不保证每个响应都返回 Engine request-ID header。

## 渠道错误 {#channel-errors}

这些错误码来自[渠道](../build/channels.md)路由，渠道已弃用。`{platform}` 是 `feishu`、`wecom` 或 `weixin`。

| Code | HTTP | 原因 | 处理方式 |
|---|---:|---|---|
| `channel.account_invalid` | 400 | `account` 不是 `default`，或者不是合法的 account 名。 | 不传 `account`，或者传 `default`。 |
| `channel.weixin_setup_required` | 400 | 用 `platform: 'weixin'` 调用 `addChannel()`。 | 改用扫码 setup 流程。 |
| `channel.dm_policy_invalid` / `channel.group_policy_invalid` | 400 | 不支持的策略值。 | 使用 `open`、`allowlist` 或 `disabled`。 |
| `channel.pairing_unsupported` | 400 | `dm_policy: 'pairing'`。 | 使用其他策略。 |
| `channel.allowlist_unsupported` | 400 | 微信 setup 使用了 `dm_policy: 'allowlist'`。 | 使用 `open` 或 `disabled`。 |
| `channel.unsupported_setting` | 400 | 平台不支持这项交互设置，例如 Slack 的群白名单。 | 发送前先看 `interaction_settings.supports_*`。 |
| `channel.settings_conflict` | 409 | `expected_config_version` 与连接当前的设置版本不一致。 | 重新读取连接，用当前的 `config_version` 重试。 |
| `channel.dingtalk_dm_policy_unsupported` | 400 | 钉钉策略不是 `open` 或 `allowlist`，或者 `allowlist` 没有列出具体的发送者 ID。 | 使用 `open`，或者配合具体 `allow_from` ID 使用 `allowlist`。 |
| `channel.permission_admin_not_supported` | 400 | 在飞书以外的平台上传了 `permission_admin_enabled`。 | 去掉该字段。 |
| `channel.not_found` | 404 | 对 Agent 没有连接的平台调用 `updateChannel()`。 | 先连接该平台。 |
| `channel.{platform}_session_not_found` | 404 | poll 或 cancel 的 setup 请求已不存在，或者属于另一个 Agent。 | 重新发起 setup 请求。 |
| `channel.conflict` | 409 | 对 Agent 已连接的平台发起 setup，或者 `addChannel()` 的凭据与已有连接不同。 | 先移除连接，再重新连接。 |
| `channel.{platform}_setup_in_progress` | 409 | 扫码已确认，连接正在保存，请求不能重新发起或取消。 | 继续轮询。 |
| *（按 status 判断）* | 429 | 几秒内 setup 请求过多。 | 等待后重试。 |

## Vault 错误（beta） {#vault-errors}

这些错误码来自 [Vault](../build/vault.md) 路由、带 Vault 字段的 `createSession()`，以及带有 Vault credential 的 Session 上的 Session 路由。Vault 处于 beta：错误码和行为在正式发布前可能变化。

Vault 路由返回 `{ "code": "vault.…", "detail": … }`；`type` 保存同一个带点的错误码。在 Session 路由上，`vault.binding_revoked`、`vault.binding_expired` 和 `vault.profile_restricted` 以 `{ "code": "vault.binding_revoked", "detail": …, "error": { "type": "vault_binding_revoked", … } }` 的形式返回：`type` 保存 runtime 错误码，`code` 保存带点的错误码。用 `vaultSessionErrorCode()` / `vault_session_error_code()` 匹配它们，该函数接受两种写法并返回带点的错误码。`code` 由 TypeScript SDK 0.15.0+ 和 Python SDK 0.10.0+ 设置。

**可用性与访问**

| Code | HTTP | 原因 | 处理方式 |
|---|---:|---|---|
| `service_api.not_found` | 404 | 在 Vault 路由上：该 key 不是 Platform API key。SDK 抛出 `VaultBetaUnavailableError`。在 revoke 路由上，也可能表示 Agent 或 Session 不存在。 | 使用 Platform API key。 |
| `vault.session_fields_unavailable` | 400 | `createSession()` 带了 Vault 字段，而 key 不是 Platform API key。SDK 抛出 `VaultBetaUnavailableError`。 | 同上，或创建不带 Vault 字段的 Session。 |
| `vault.management_forbidden` | 403 | 该 key 不能管理这个 scope 的 Vault：具名 Project 的 key 读取或修改 org Vault，或任意 key 列出、创建另一种 scope 的 Vault。Default Project 的 key 按 ID 读取 project Vault 时得到的是 `404 vault.not_found`。 | 使用对应 scope 的 key。 |
| `vault.not_found` | 404 | Vault、credential、离职记录（offboarding ledger）或 binding 不存在，或不在该 key 的 scope 内。读取已删除的资源也返回此错误；重试 delete 仍返回 `204`。 | 检查 ID 和 key。 |
| `vault.project_not_found` | 404 | `project_id` 不是该 key 自己的 Project。 | 传该 key 所属 Project 的 `proj_…` ID。 |
| `platform.project_rebuild_required` | 409 | 该 key 的 Project 早于 Vault 所需的 project 记录。 | 联系 ZooWork 支持。 |

**请求错误：修正请求，不要原样重试**

| Code | HTTP | 原因 |
|---|---:|---|
| `vault.invalid_request` | 400 | body 或 query 无效。`detail.errors` 列出字段位置和原因，不会回显提交的值。 |
| `vault.idempotency_key_required` / `vault.invalid_idempotency_key` | 400 | 写请求没有 `Idempotency-Key`，或该 key 不是 1–256 个字符，或含控制字符或首尾空格。 |
| `vault.revision_required` / `vault.invalid_revision` | 400 | 更新、归档、删除或 revoke 时没有带十进制的 `If-Match` revision。 |
| `vault.project_required` | 400 | project Vault 没有显式的 `project_id`。 |
| `vault.unsupported_purpose` | 400 | credential 的 `purpose` 不是 `mcp`。 |
| `vault.invalid_vault_request` | 400 | 传了 `credential_bindings`、`external_user_ref` 或 `vault_binding_options`，但没有非空的 `vault_ids`。 |
| `vault.isolation_required` | 400 | 带 Vault 字段创建 Session 时没有传 `isolation`。传入 `isolation: "session"` 或 `"shared"`。复用同一个 `Idempotency-Key` 重试时也要传。 |
| `vault.unsupported_binding_option` | 400 | `allow_delegate` 或 `allow_unattended` 被设为 `true`。 |
| `invalid_request` | 400 | 带非空 `vault_ids` 时：`runtime_mode` 不是 `active`，或传了 `config_version`、`skill_config_version`、`idle_compaction`，或 `vault_binding_options.expires_at` 已过期。 |
| `vault.binding_denied` | 403 | `credential_bindings` 中的某项指向不是该 Agent 的 Vault Server，或指向所挂载 Vault 之外的 credential，或 URL 不匹配。 |
| `vault.payload_too_large` | 413 | 请求过大。 |

**冲突与状态**

| Code | HTTP | 原因 | 处理方式 |
|---|---:|---|---|
| `vault.credential_missing` | 409 | 该 Agent 的某个 Vault Server 在所挂载的 Vault 中没有匹配的 credential。 | 用该 Server 的准确 URL 添加 credential，或挂载正确的 Vault。 |
| `vault.credential_ambiguous` | 409 | 多个 credential 匹配同一个 Server。 | 在 `credential_bindings` 中指定其中一个。 |
| `vault.idempotency_conflict` | 409 | 该 key 已用于另一个不同的请求。 | 新操作使用新的 key。 |
| `vault.archived` / `vault.credential_archived` | 409 | Vault 或 credential 已归档。 | 新建一个。 |
| `vault.project_archived` | 409 | Project 已归档。 | 使用 active 的 Project。 |
| `vault.credential_limit` | 409 | 该 Vault 已有 100 个 active credential。 | 归档或删除不用的 credential。 |
| `vault.conflict` | 409 | 其他状态冲突。 | 重新读取该资源。 |
| `vault.revision_conflict` | 412 | `If-Match` 不是当前 revision。 | 读取该资源，再决定是否用它的当前 revision 重试。 |
| `vault.binding_revoked` | 409 | 在 binding 已被 revoke 的 Session 上发送消息、工具结果或审批。 | 如果用户仍有访问权限，开启新的 Session。 |
| `vault.binding_expired` | 409 | 同上，发生在 binding 的 `expires_at` 之后。 | 开启新的 Session。 |
| `vault.profile_restricted` | 403 | 对带有 Vault credential 的 Session 做单 Session 的配置修改。 | 改为修改 Agent 配置。 |

**临时故障：使用同一个 `Idempotency-Key` 重试**

| Code | HTTP | 含义 |
|---|---:|---|
| `vault.unavailable` | 503 | Vault 没有响应。写操作可能已经生效；重试会重放它。 |
| `vault.runtime_unavailable` | 503 | 当前无法使用 Vault credential。 |
| `vault.busy` | 503 | 并发验证过多。 |
| `vault.credential_temporarily_unavailable` | 503 | 当前无法读取该 credential。 |
| `vault.key_unavailable` | 503 | 已存储的 credential 材料无法再被读取。通过更新提交新的材料。 |
| `vault.rate_limited` | 429 | Vault 请求过多。存在 `Retry-After` 时按它等待。 |
| `vault.invalid_response` | 502 | Vault 返回了网关无法使用的响应。 |

**Schedule 路由**

创建、更新或启用[带 Vault 凭据的 Schedule](../build/schedules.md#vault-credentials) 时可能返回下列错误；`session_access_denied` 和 `origin_session_deleted` 也适用于其他 Schedule。`type` 中是这里列出的 runtime 写法。对于 `vault_binding_revoked` 和 `vault_binding_expired`，响应体还带 `code`，值为 `vault.binding_revoked` / `vault.binding_expired`，与 Session 路由相同，因此 `vaultSessionErrorCode()` / `vault_session_error_code()` 能匹配它们。其他错误码以 `{ "error": { "type", "message" } }` 返回，不带 `code`。同时保留按 `status` 处理的兜底分支。

| `type` | HTTP | 原因 | 怎么处理 |
|---|---:|---|---|
| `session_access_denied` | 403 | `sessionTarget` 指向 Schedule 不能使用的 Session：已删除或已归档、由 `sessions_spawn` 启动、位于其他 Session 的隔离树中，或不属于这个 Agent。为已归档或已删除的 Session 创建启用的 Schedule，或启用目标已归档或已删除的 Schedule，对任何 Schedule 都返回这个错误，适用 `origin_session_deleted` 时除外；Agent 在 API Session 或渠道对话中用 `cron` 创建的 Schedule，在创建时和启用时，指向创建它的 Session 以外的任何 Session 也返回它。 | 指向你的应用用 Vault 字段创建的 Session，或在 Schedule 上声明授权。目标已归档或已删除的 Schedule，请删除。Agent 用 `cron` 创建的 Schedule，请使用 `current` 或 `isolated`。 |
| `origin_session_deleted` | 409 | 启用 Agent 在 API Session 中用 `cron` 创建、而那个 Session 之后已被删除的 Schedule。 | 删除这个 Schedule。 |
| `vault_binding_revoked` / `vault_binding_expired` | 409 | 被唤醒 Session 的 binding 已撤销或已过期。 | 创建新的 Session，并为它创建新的 Schedule。 |
| `vault_archived` | 409 | 授权中的 Vault 已归档。 | 使用活跃的 Vault。 |
| `invalid_vault_request` | 400 | 授权中给了 `isolation` 但没有非空的 `vault_ids`、用了 `isolation: "shared"` 或 `vault_binding_options.expires_at`；或 PUT 去掉授权，或给创建时没有授权的 Schedule 加上授权。 | 修正请求，或删除 Schedule 后重新创建。 |
| `isolation_required` | 400 | 给了非空的 `vault_ids` 但没有 `isolation`。 | 发送 `isolation: "session"`。 |

Schedule 启用时，授权按创建 Session 的规则检查，所以 Agent 看不到的 Vault 返回 `404`，凭据缺失或不唯一返回 `409`，`credential_bindings` 中不匹配的选择返回 `403 binding_denied`。

run 内部失败的 MCP 调用不是 HTTP 错误。它在事件流中以 `agent.error` 出现，带 `kind: "mcp_authentication_failed"` 或 `"mcp_connection_failed"`、Server 名称和 `reason`；检查 credential 的 `health` 和 binding。

## 什么可以安全重试 {#what-is-safe-to-retry}

重试安全性是按操作论的，不是按错误论的。SDK 不会替你重试任何东西。

| 操作 | 能否安全重试 | 原因 |
|---|---|---|
| `listModels`、`getAgent`、`getSession`、`listEvents`、`listAgentSkills`，以及其余的 `list*` / `get*` 读操作 | **能** | 都是读。网络错误和 5xx 用指数退避重试。 |
| `startAgent`、`stopAgent` | **先核对结果** | 成功回执可能带 warnings，但非 2xx 仍然抛错；stop 可能在 desired state 已写入后才失败。先 `getAgent` 对账，再决定是否重试。 |
| `deleteAgent` | **先核对** | 首次成功为 204，重复删除返回 404。只有确认该 Agent 原本属于未变化的 key scope 时，才能把它作为清理完成处理；一般的 404 也可能表示资源无权访问。 |
| `streamEvents` | **能** | 用最后一个事件的续传令牌重连——`{ cursor: ev.cursor }`。服务端续传日志；处理成功后再保存游标，应用副作用不因此获得 exactly-once 保证。**不要**用 `{ after: lastSeq }` 重连：那会切到废弃的 engine-only 通道，它会丢掉你自己发的 input 事件（`user.message`、`user.interrupt`、`user.tool_confirmation`、`user.custom_tool_result`、`system.message`）。 |
| `createAgent`、`createSession` | **复用 key 与 body** | HTTP `Idempotency-Key` 的创建契约；不要每次重试都换 key。 |
| `createSchedule` | **稳定 ID 与相同定义** | 同 `schedule_id`、同定义可收敛，不同定义冲突；不是靠 key 创建唯一性。 |
| `updateAgent`、`putAgentSkill`、`deleteAgentSkill` | **不能** | 每次成功都会 bump `config_version`。超时之后先 `getAgent()` 对账，再决定怎么办。 |
| `updateSchedule`、`deleteSchedule` | **不能** | 这两条都不提供跨超时的幂等保证。超时之后请列出这个 agent 的定时任务、读它们的运行记录来对账，不要把这次写入再发一遍。 |
| `postEvents` | **复用逐事件 key** | key 在每条事件 body 的 `idempotency_key`，不是 HTTP header。保持同 key、同内容；没有 key 的盲重试可能重复投递。 |

### create 调用上的 `Idempotency-Key`

不同操作使用不同的幂等机制。HTTP key、event key、稳定资源 ID 和内容去重相互独立，都不提供 exactly-once 保证。`createAgent` 和 `createSession` 将 HTTP `Idempotency-Key` 作为最后一个参数传入。两个常用例子是：

```ts
const created = await client.createAgent(
  { resource: { name: 'research-agent' } },
  'provision-research-agent-1',
)

const session = await client.createSession(
  agentId,
  { initial_events: [{ type: 'user.message', content: userInput }] },
  `chat-${incomingMessageId}`,
)
```

agent 创建的唯一性域是 `(agent.create, key)`。同一个 key、同一份 body 重放，返回第一次的结果。同一个 key 换一份 body 重放，是 `409 idempotency_conflict`。

key 的重放有最短保留期：Agent 创建至少 7 天；Session 创建和 Agent webhook 写操作（create、rotate-secret、test 和 redeliver）至少 24 小时。保存的结果被清理后，同一个 key 会作为新请求执行，所以过晚重试 `createAgent()` 会创建第二个 Agent。重试较早的请求之前，先列出你的资源并核对状态。

**key 要从你自己系统里稳定的东西派生** ——入站消息的 id、你正在为之开通资源的那条任务记录的 row id——不要用调用时现生成的值。每次尝试都换一个随机 key，这个 header 就白加了，因为需要收敛到第一次调用上的，正是这次重试。

### `config_version` 不是幂等回执

很容易想用这个版本号判断一次写有没有落地。它在两个方向上都不成立。

- **配置写入会增加版本，即使内容相同；仅修改 ownership 不会。** 没有空操作检测，所以「版本号变了」不代表你的值改变了任何东西。
- **不是你发起的写也会 bump 它。** `createAgent()` 之后网关立刻替 agent 代种模型凭证，每一次都 bump 一次版本：创建回执上写着 `1`，紧接着第一次 `getAgent()` 常常已经是 `3` 了。

```ts
const before = (await client.getAgent(agentId)).status?.config_version   // 4
await client.updateAgent(agentId, { labels: { probe: 'x' } })
const first  = (await client.getAgent(agentId)).status?.config_version   // 5
await client.updateAgent(agentId, { labels: { probe: 'x' } })            // identical body
const second = (await client.getAgent(agentId)).status?.config_version   // 6 - bumped anyway
```

把它当成一个不透明的单调递增计数器。要判断一次超时的 `updateAgent()` 到底有没有落地，就把值从 `declared` 里读回来自己比对。

为 `updateAgent()` 传入正整数 `expected_config_version`，即可让版本校验和更新原子执行。
版本不再匹配时返回 `409 active_config_changed`，配置保持不变。重新读取并根据当前配置计算改动后再重试；
只替换版本号并重发旧 body，仍可能覆盖其他写入者的改动。省略该字段时，按后写覆盖先写的方式无条件更新。
独立的 `upgradeSystemPrompt()` 使用必填版本前置条件，冲突返回 `409 config_version_changed`。

## 一个完整示例

这段开通流程扛得住你真正会遇到的两种失败：agent 是停止的，以及一次不知道有没有落地的创建。

```ts
import { createZooworkClient, ZooworkError } from '@zoowork-ai/sdk'

const client = createZooworkClient({ apiKey: process.env.ZOOWORK_API_KEY })

async function openSession(agentId: string, text: string, jobId: string) {
  try {
    return await client.createSession(
      agentId,
      { initial_events: [{ type: 'user.message', content: text }] },
      `job-${jobId}`, // stable key: a retry converges on the first session
    )
  } catch (e) {
    if (!(e instanceof ZooworkError)) throw e // network or abort, not an API answer

    if (e.type === 'agent_not_running') {
      await client.startAgent(agentId)      // warnings here are informational
      // Polls desired_state, the only field that gates session calls. Throws 408/'timeout'.
      await client.waitUntilRunning(agentId)
      return client.createSession(
        agentId,
        { initial_events: [{ type: 'user.message', content: text }] },
        `job-${jobId}`,
      )
    }

    if (e.status === 404) {
      // Missing, soft-deleted, or another organization's. Not necessarily "deleted".
      throw new Error(`agent ${agentId} is not visible to this key`)
    }

    if (e.status === 401) {
      // Authentication failure; check the API key.
      throw new Error('API key rejected - check ZOOWORK_API_KEY')
    }

    throw e
  }
}
```

这段代码有三件事是刻意的：

- 它在碰 `.type` 之前先用 `instanceof ZooworkError` 收窄类型，这样传输层的失败会往外抛，而不会被误当成 API 的回答。
- 有 type 的地方按 `type` 分支，可能没有 type 的地方回落到 `status`。
- 重试时复用同一个 `Idempotency-Key`。这就是这个 key 的全部意义。

## 下一步

- [TypeScript SDK 参考](./typescript-sdk.md) —— 每个方法、类型和辅助函数。
- [Agents](../build/agents.md) —— 启动、停止，以及这一页背后的 `config_version` 语义。
