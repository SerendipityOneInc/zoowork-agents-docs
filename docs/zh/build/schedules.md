---
title: Schedules
description: 定时运行 Agent（包括使用 Vault 凭据）、覆盖 thinking 档位、检查执行记录并评价结果。
source: /en/build/schedules
source_hash: 8b34e801f5a46850fa245d55e0c2dd5b08aa79ae5e08bec417581cbeaaedce8d
---

# Schedules

Agent 需要在没有新的应用消息时运行，可以创建 schedule。每次触发都会向 Agent 派发工作。派发和最终 run 要分别检查：成功启动工作，不证明结果已完成或正确。

使用有该 Agent 权限的后端 API key，以及[认证](../get-started/authentication.md)中配置的 `client`。Agent ID 在 TypeScript 中记为 `agentId`，Python 中记为 `agent_id`，curl 中使用 `AGENT_ID`。Python 的 `await` 示例在 async 函数内运行。需要执行定时工作前，先启动 Agent。

## 创建 Schedule {#create-a-schedule}

下面的例子创建一个已启用的 schedule，在上海时区每天 09:00 生成 digest。创建后自动调度即生效；手动触发会额外执行一次，不改变原来的频率。选择频率和任务内容时要考虑这一点。

建议先在普通 Session 中测试任务内容；这能验证任务本身，不能验证 schedule 派发。需要测试 Schedule 本身时，选择下一次自动触发时间在测试窗口之后的 cadence，并在测试结束后立即 pause 或删除。较短的 interval 在启用期间会持续自动触发，也会继续消耗 credits。

::: code-group

```ts [TypeScript]
const scheduleId = 'daily-digest'
await client.createSchedule(agentId, {
  schedule_id: scheduleId,
  schedule: { kind: 'cron', expr: '0 9 * * *', tz: 'Asia/Shanghai' },
  payload: { kind: 'agentTurn', message: 'Summarise yesterday and include source links.' },
  sessionTarget: 'isolated',
  enabled: true,
})
```

```python [Python]
schedule_id = "daily-digest"
await client.create_schedule(agent_id, {
    "schedule_id": schedule_id,
    "schedule": {"kind": "cron", "expr": "0 9 * * *", "tz": "Asia/Shanghai"},
    "payload": {"kind": "agentTurn", "message": "Summarise yesterday and include source links."},
    "sessionTarget": "isolated",
    "enabled": True,
})
```

```bash [curl]
curl "$ZOOWORK_BASE_URL/agents/$AGENT_ID/schedules" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{
    "schedule_id":"daily-digest",
    "schedule":{"kind":"cron","expr":"0 9 * * *","tz":"Asia/Shanghai"},
    "payload":{"kind":"agentTurn","message":"Summarise yesterday and include source links."},
    "sessionTarget":"isolated",
    "enabled":true
  }'
```

:::

| 字段 | 含义 |
|---|---|
| `schedule_id` | 你选择的稳定 ID，匹配 `^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`。 |
| `schedule` | 运行频率。本例使用 `kind: "cron"`、cron `expr`、IANA `tz`。 |
| `payload` | 派发的工作。`agentTurn` 使用非空 `message`。 |
| `sessionTarget` | `isolated` 每次触发创建新 session，省略时也采用这个默认值。 |
| `enabled` | 自动和手动执行都要求为 true；它不表示 run 的结果。 |

201 receipt 带有公共 `schedule_id`。旧 `schedule_name` 保留用于兼容；使用 `schedule_id` 访问下面的 endpoint。Create receipt 不包含完整定义，需要通过 GET 读取。

用相同 ID 和相同定义再次创建，会核对已有 schedule。相同 ID 配不同定义返回 409。使用稳定 ID 恢复丢失的 response；见[错误与重试](../reference/errors.md)。

### 编写 cron 表达式 {#write-the-cron-expression}

使用标准的五段式表达式（分钟、小时、日、月、星期），时区以 IANA 名称写在 `tz` 里，例如 `Asia/Shanghai` 或 `UTC`。`tz` 无法识别，或调度器无法解析表达式（例如分钟写成 `61`）时，创建和更新返回 `400 invalid_request`，错误消息会说明原因。不要在 `expr` 里加 `CRON_TZ=` 或 `TZ=` 前缀，也不要用 `@daily` 这类 macro 或六段式写法。API 会把 `expr` 原样交给调度器，不会拒绝这些写法，所以一个不标准的表达式可能被接受，然后在你没想到的时间触发。保存后用 GET 读回定义，检查 `scheduleSpec`。

### 触发重叠时 {#when-firings-overlap}

一次触发不会等上一次 run 结束。默认的 `isolated` target 每次触发都会新开一个 Session，所以下一次触发到来时如果上一次 run 还没结束，两个 run 会并行执行。使用 `sessionTarget: "session:<session_id>"` 时，`agentTurn` 触发会在那个 Session 里排队，等当前 turn 结束后再执行。把间隔设得比一次 run 的通常耗时更长；如果 run 不能重叠，就让它们指向同一个 Session。

### 选择对话 {#choose-the-conversation}

`sessionTarget: "session:<session_id>"` 指向该 Agent 已有的 session。创建后不能修改 `sessionTarget`。需要改变对话目标时，创建另一个 schedule。目标 Session 带有 Vault 凭据时另有规则，见[带 Vault 凭据的 Schedule](#vault-credentials)。

### 目标 Session 被归档或删除时 {#target-session-archived-or-deleted}

指向某一个 Session 的 Schedule，即使用 `session:<session_id>`，或 Agent 用 `cron` 创建、使用 `current` 的 Schedule，在那个 Session 被归档或删除后会停下。下一次触发不投递任何内容：这次 run 记为 `skipped`，`schedule.skipped` 的 `reason` 为 `target_session_archived` 或 `target_session_deleted`，Schedule 被暂停，`pauseReason` 取同一个值。`deleteAfterRun` 为 `true` 的 Schedule，目标被删除时直接删除，目标只是被归档时暂停。`isolated` Schedule 不受影响。目标 Session 带 Vault 凭据、且其 binding 同时已撤销或过期时，目标被归档会让 Schedule 改以 `vault_binding_revoked` 或 `vault_binding_expired` 暂停，`deleteAfterRun` 为 `true` 的则被删除。Agent 在 API Session 中用 `cron` 创建的 Schedule，那个 Session 被删除时原因是 `origin_session_deleted`，见 [API Session 里的 `cron`](#cron-in-api-sessions)。

- Schedule 在下一次触发时才停下，不是在 Session 被归档或删除的那一刻。
- 为已归档或已删除的 Session 创建启用的 Schedule，或启用一个已停用的 Schedule，返回 `403 session_access_denied`；Agent 在 API Session 中用 `cron` 创建、而那个 Session 之后已被删除的 Schedule，启用改为返回 `409 origin_session_deleted`。API 没有取消归档或恢复 Session 的操作，所以这样的 Schedule 不能再运行，请删除它。
- 通过 Schedule 路由发送的其他更新，例如修改名称、时间规则或 `enabled: false`，在暂停前后都会被接受；仍处于启用状态的 Schedule 在下一次触发时暂停。Agent 在带 Vault 凭据或隔离模式的 Session 中用 `cron` 创建的 Schedule 也是这样，只有一点不同：它仍处于启用状态、而那个 Session 的 binding 已撤销或过期时，保持启用的更新返回 `409 vault_binding_revoked` 或 `409 vault_binding_expired`，请先发送 `enabled: false`。例外是你的应用为[唤醒带凭据的 Session](#wake-a-session-with-credentials) 创建的 Schedule：那个 Session 被归档或删除后，每次更新都返回 `403 session_access_denied`，只能删除这个 Schedule。

`isolated` target 不是 Session 隔离。它创建的 Session 只分开保存对话历史，仍使用 Agent 的 workspace 和 Memory。文件和记忆隔离见[每用户一个 Agent](./per-user-agents.md)。

### 渠道对话里的 `cron` {#cron-in-channel-conversations}

经[渠道](./channels.md)到达 Agent 的对话，例如飞书群里的一个话题或一段私聊，Agent 的 `cron` 工具遵循与 [API Session](#cron-in-api-sessions) 相同的目标规则：

- 目标只能是这个对话自己的 Session（`current`，或指向它的 `session:<session_id>`）或 `isolated`（每次触发新建一个 Session）。指向其他 Session 返回 `403 session_access_denied`，创建停用的 Schedule 时也一样；即使同一个人在同一渠道里能使用那个 Session，例如同一个群的另一个话题，也一样。不存在的 Session 得到同样的回答。要在另一个对话中安排工作，就给那个对话发消息，让 Agent 在那里创建 Schedule。
- 已经指向其他 Session 的 Schedule 不会投递。在那个 Session 未被归档或删除期间，每次触发记为失败的 run，发送 `schedule.dispatch_failed`，其 `error_class` 为 `SCHEDULE_SESSION_ACCESS_DENIED`，Schedule 不会被暂停。`deleteAfterRun` 为 `true` 的，在那次触发后被删除，`schedule.dispatch_failed` 是它的最后一个事件，之后没有 `schedule.deleted`。那个 Session 被归档或删除后，下一次触发按[目标 Session 被归档或删除时](#target-session-archived-or-deleted)暂停或删除它。你的应用可以通过 Schedule 路由改名、暂停和删除它。Agent 只在仍能使用那个 Session 时能修改或暂停它，删除始终可用。再次启用返回 `403 session_access_denied`，你的应用和 Agent 都一样。
- 与 API Session 不同，删除对话的 Session 只会停下指向它的 Schedule（`current`，或指向它的 `session:<session_id>`）：它们的下一次触发被跳过，以 `target_session_deleted` 暂停，`deleteAfterRun` 为 `true` 的则被删除。`isolated` Schedule 会继续触发，不再需要时通过 Schedule 路由删除它。`origin_session_deleted` 不适用于渠道对话。
- 你的应用通过 Schedule 路由创建的 Schedule 仍然可以指向该 Agent 的任意 Session。

## 检查并触发一次 {#inspect-and-trigger-once}

curl 中设置 `SCHEDULE_ID=daily-digest`。读取已保存定义：

::: code-group

```ts [TypeScript]
const schedule = await client.getSchedule(agentId, scheduleId)
```

```python [Python]
schedule = await client.get_schedule(agent_id, schedule_id)
```

```bash [curl]
curl "$ZOOWORK_BASE_URL/agents/$AGENT_ID/schedules/$SCHEDULE_ID" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY"
```

:::

Read response 与 create request 使用不同字段形式。响应带公共 `schedule_id` 和兼容字段。修改频率时传 `schedule`，不要把 read response 的 `scheduleSpec` 原样放回 update。

对已启用的 schedule 手动触发一次，不改变运行频率。如果之前暂停了 schedule，请先[启用](#enable-pause-and-delete)；启用也会恢复自动调度：

::: code-group

```ts [TypeScript]
const receipt = await client.triggerSchedule(agentId, scheduleId)
```

```python [Python]
receipt = await client.trigger_schedule(agent_id, schedule_id)
```

```bash [curl]
curl -X POST "$ZOOWORK_BASE_URL/agents/$AGENT_ID/schedules/$SCHEDULE_ID/trigger" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY"
```

:::

Trigger receipt 只表示请求被接受，不证明执行或完成。disabled schedule 也可能返回 `triggered: true`，随后产生 `schedule.skipped`，`reason` 为 `disabled`。Agent 或它的 Computer 没有运行时，触发同样会被跳过，`reason` 为 `runtime_stopped`。不能用 disabled schedule 作为仅手动执行的测试模式。运行列表还可能没有 `status` 和 `session_id`；字段缺失不代表成功。接着检查最近触发记录：

::: code-group

```ts [TypeScript]
const runs = await client.listScheduleRuns(agentId, scheduleId, { limit: 20 })
```

```python [Python]
runs = await client.list_schedule_runs(agent_id, schedule_id, limit=20)
```

```bash [curl]
curl "$ZOOWORK_BASE_URL/agents/$AGENT_ID/schedules/$SCHEDULE_ID/runs?limit=20" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY"
```

:::

SDK 方法直接返回 run 列表；HTTP response 将列表放在 `runs` 数组中。`limit` 默认 20，上限 100。Entry 可能来自不同来源；先读 `source`，再解释来源专属字段。有 run/session 关联时，通过[事件](./events.md)、[run output](./session-operations.md#read-output-for-one-run)或 [Webhooks](./webhooks.md)继续观察。Skipped、dispatch failure 与已启动后失败的 run 不是同一种结果。

## 开启、暂停和删除 {#enable-pause-and-delete}

恢复已暂停的 schedule 时，先启用再手动触发。启用也会恢复自动调度：

::: code-group

```ts [TypeScript]
await client.updateSchedule(agentId, scheduleId, { enabled: true })
```

```python [Python]
await client.update_schedule(agent_id, schedule_id, {"enabled": True})
```

```bash [curl]
curl -X PUT "$ZOOWORK_BASE_URL/agents/$AGENT_ID/schedules/$SCHEDULE_ID" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"enabled":true}'
```

:::

用相同 update 传 `enabled:false`，暂停后续执行，包括手动触发。暂停不会取消已经派发的工作；同时需要停止当前 run 时，使用 [session interrupt](./events.md#user-interrupt)。Schedule 无法再运行时，例如 Vault 凭据不再可用、目标 Session 已被归档，平台也会暂停它，见[被平台暂停](#paused-by-the-platform)。

不再需要时删除 schedule：

::: code-group

```ts [TypeScript]
await client.deleteSchedule(agentId, scheduleId)
```

```python [Python]
await client.delete_schedule(agent_id, schedule_id)
```

```bash [curl]
curl -X DELETE "$ZOOWORK_BASE_URL/agents/$AGENT_ID/schedules/$SCHEDULE_ID" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY"
```

:::

停止或删除 Agent 不会删除它的 schedule。Agent 或它的 Computer 没有运行期间，schedule 仍然保留定义，每次触发都会以 `schedule.skipped` / `reason: "runtime_stopped"` 跳过；被跳过的触发之后不会补跑。显式管理 schedule 生命周期，并在删除 Agent 之前先删除 schedule：Agent 删除后，schedule 路由会返回 404。见[停止与删除](./agents.md#停止与删除)。Update/delete response 不确定时，通过 read/list 核对状态，不要假设 retry 一定没有影响。

## Payload 和限制 {#payloads-and-limits}

最小流程使用 `agentTurn`。它的其他字段包括 `model`、`thinking`、`toolsAllow`、`timeoutSeconds` 和下面的 `outcome`。`timeoutSeconds` 限制执行时间，不是金额 budget；`0` 清除这个 timeout override。

如果模型结束一个定时回合时没有回复，而这个回合也没有别的可交付内容（例如已发布的 Artifact 或 `message` 工具发出的消息），runtime 会重试一次模型调用。第二次仍然没有回复时，run 会失败，而不是发出一条空消息。

管理 HTTP API 也识别 `systemEvent` 和 `command` payload。它们是不同执行方式，不是填写 `agentTurn` message 的另两种写法。Agent 自己创建的 schedule 有更窄规则，不能把这些限制套在所有 API 请求上，也不能假设 runtime scheduling tool 与公共 SDK 的选项完全相同。

公共 Session API 没有花费上限或提高 budget 恢复的 contract。[Usage](../reference/usage.md) 用于观察消耗；设置 timeout 或暂停 schedule 不会撤销已经产生的消耗。

### 用量归属 {#usage-attribution}

每次触发的用量归到创建这个 Schedule 的 API key：调用创建接口的 key；Agent 用 `cron` 建的 Schedule，归到 Agent 建它的那一轮所属的 key。那一轮不来自 API key 时，用量不归到任何 key。无论哪种情况，付费方都是 Agent 所属的组织。

- 之后用别的 key 更新，不改变归属。
- 创建它的 key 被吊销后，之后的触发仍带着这个 key 的 ID。
- 只对 2026-12-13 起创建的 Schedule 生效。之前创建的 Schedule，其触发不归到任何 key。

GET 单个 Schedule 时，归属在 `originMetadata.usageAttribution` 中返回；列表项不带它。`apiKeyId` 是 key 的 ID，不是密钥本身。

```json
{
  "schedule_id": "daily-digest",
  "originMetadata": {
    "kind": "management",
    "usageAttribution": {
      "source": "managed_api",
      "apiKeyId": "…",
      "actorUid": "…",
      "orgId": "…"
    }
  }
}
```

示例省略了响应中的其他字段。

## 带 Vault 凭据的 Schedule {#vault-credentials}

2026-12-13 起在 production 可用。Schedule 可以用三种方式使用用户的 [Vault](./vault.md) 凭据执行工作：

| 方式 | 谁创建 | 每次触发 |
|---|---|---|
| [唤醒带凭据的 Session](#wake-a-session-with-credentials) | 你的应用 | 给那个 Session 加一轮，使用它自己的 binding。 |
| [给 Schedule 授予凭据](#grant-credentials-to-a-schedule) | 你的应用 | 新建一个 `session` Session，挂一条新的 binding。 |
| [API Session 里的 `cron`](#cron-in-api-sessions) | Agent，用它的 `cron` 工具 | 在当前 Session 里运行，或新建一个继承其凭据的 Session。 |

这三种都没有可以通知的对话，所以 `delivery.mode` 必须是 `none`。通过 [webhooks](./webhooks.md) 了解触发：`schedule.dispatched` 带执行这次触发的 Session 的 `session_id`，`run.*` 事件跟踪它的 run。被跳过的触发改为发送 `schedule.skipped`，不带 `session_id`。在[运行列表](#inspect-and-trigger-once)中，指向某一个 Session 的 Schedule（`session:<id>`，或用 `cron` 指向当前 Session）的每一项都带该 Session 的 `session_id`，被跳过的触发也带。`isolated` Schedule（包括带授权的）的项带这次触发所新建 Session 的 `session_id`；该 Session 不存在时就没有：触发在新建 Session 之前就被跳过，或者该 Session 已被删除。再通过 Sessions API 读取该 Session。

::: warning Agent 服务多个用户时，先决定它是否保留 `cron`
`cron` 默认提供，Agent 能否给自己安排工作只由它的 `tool_policy` 决定，没有按 Session 的开关。在带某个终端用户凭据的 Session 中，Agent 可以创建无人值守、继续使用这些凭据的 Schedule。要阻止这一点，在 Agent 的 [`resource.tool_policy`](./tools.md#用-tool-policy-收窄工具集) 中禁用 `cron`：

```json
{"deny":["cron"]}
```

策略中已有 `deny` 时，把 `cron` 加进去。更新会替换整个策略，所以其余部分也要一起发送。之后这个 Agent 在任何 Session 中都不能创建 Schedule。

禁用 `cron` 不会暂停或删除 Agent 已经创建的 Schedule，它们会继续使用创建它们的 Session 的凭据触发。列出 Agent 的 Schedule，跳过 `completed: true` 的项：它们是 `deleteAfterRun` 为 `true`、已经触发并被删除的 Schedule，GET 会返回 `404`。逐个 GET 其余的，删除 `originMetadata.surface` 为 `"session_api"` 的；其中同时带 `originMetadata.vaultBindingId` 的，是在带 Vault 凭据的 Session 中创建的。Agent 在渠道对话中创建的 Schedule 也带 `origin: "agent"`，但没有 `surface`；除非你也想删掉，否则保留它们。列表项不带 `origin` 和 `originMetadata`。
:::

### 唤醒带凭据的 Session {#wake-a-session-with-credentials}

把 `sessionTarget: "session:<session_id>"` 指向同一 Agent 中带 Vault 凭据的 Session。每次触发给那个 Session 加一轮，使用它自己的 binding。Session 忙时，触发排在当前 turn 之后。

- 目标不能已删除或已归档，并且必须持有自己的 binding：由 `sessions_spawn` 启动的 Session，或位于其他 Session 隔离树中的 Session，都不符合。否则创建返回 `403 session_access_denied`。
- `delivery.mode` 必须是 `none`，不接受 `wakeMode: "next-heartbeat"`。两者都返回 `400`。
- 创建或启用 Schedule 时 binding 已撤销或过期，请求返回 `409 vault_binding_revoked` 或 `409 vault_binding_expired`。
- 只有你的应用能创建这种 Schedule。Agent 的 `cron` 工具不能以另一个带凭据的 Session 为目标。
- 目标之后被归档或删除时，下一次触发被跳过，Schedule 被暂停，见[目标 Session 被归档或删除时](#target-session-archived-or-deleted)。binding 同时已撤销或过期时，Session 已删除则 `pauseReason` 为 `target_session_deleted`，只是归档则为 binding 对应的原因；`deleteAfterRun` 为 `true` 的 Schedule 这时被删除。Session 一被归档或删除，对这个 Schedule 的每次更新，包括改名或 `enabled: false`，都返回 `403 session_access_denied`，在那次触发之前也一样；请删除它。

### 给 Schedule 授予凭据 {#grant-credentials-to-a-schedule}

随 Schedule 一起发送[创建 Session](./vault.md#start-a-session-with-the-vault) 时的 Vault 字段：`isolation`、`vault_ids`，以及可选的 `credential_bindings` 和 `external_user_ref`。每次触发新建一个 `session` Session，挂一条新的 binding，并在其中执行一轮。SDK 把这些字段作为 Schedule 输入的普通字段原样传递。

::: code-group

```ts [TypeScript]
await client.createSchedule(agentId, {
  schedule_id: `daily-sync-${user.id}`,
  schedule: { kind: 'cron', expr: '0 9 * * *', tz: 'Asia/Shanghai' },
  payload: { kind: 'agentTurn', message: 'Sync open tickets.' },
  sessionTarget: 'isolated',
  delivery: { mode: 'none' },
  isolation: 'session',
  vault_ids: [vaultId],
  external_user_ref: user.id,
  enabled: true,
})
```

```python [Python]
await client.create_schedule(agent_id, {
    "schedule_id": f"daily-sync-{user_id}",
    "schedule": {"kind": "cron", "expr": "0 9 * * *", "tz": "Asia/Shanghai"},
    "payload": {"kind": "agentTurn", "message": "Sync open tickets."},
    "sessionTarget": "isolated",
    "delivery": {"mode": "none"},
    "isolation": "session",
    "vault_ids": [vault_id],
    "external_user_ref": user_id,
    "enabled": True,
})
```

```bash [curl]
jq -n --arg vault "$VAULT_ID" --arg user "$USER_ID" \
  '{schedule_id:("daily-sync-" + $user),
    schedule:{kind:"cron", expr:"0 9 * * *", tz:"Asia/Shanghai"},
    payload:{kind:"agentTurn", message:"Sync open tickets."},
    sessionTarget:"isolated", delivery:{mode:"none"},
    isolation:"session", vault_ids:[$vault], external_user_ref:$user, enabled:true}' |
  curl -sS --fail-with-body "$ZOOWORK_BASE_URL/agents/$AGENT_ID/schedules" \
    -H "Authorization: Bearer $ZOOWORK_API_KEY" \
    -H 'Content-Type: application/json' \
    --data-binary @-
```

:::

创建和 PUT 时检查的形状规则：

- `isolation` 必须是 `session`。`isolation: "shared"`、`isolation: "session"` 但没有非空的 `vault_ids`，或 `vault_binding_options.expires_at`，返回 `400 invalid_vault_request`。给了非空 `vault_ids` 但没有 `isolation` 返回 `400 isolation_required`，无法识别的 `isolation` 值返回 `400 invalid_request`。
- 创建时只给 `vault_ids: []` 或 `null`、没有其他 Vault 字段，会被忽略，Schedule 按不带凭据的普通 Schedule 创建。对已有授权的 Schedule，带这种值的 PUT 返回 `400 invalid_vault_request`，见下文。声明授权时，始终同时发送 `isolation: "session"` 和非空的 `vault_ids`。
- `sessionTarget` 必须是 `isolated` 或省略，`delivery.mode` 必须是 `none`。不接受 `command` payload 和 `wakeMode: "next-heartbeat"`。
- Schedule 只能有一条时间规则：一个 cron 表达式、一个 `every` 间隔或一个 `at` 时间点，相邻两次触发至少间隔 5 分钟。
- 在创建时声明授权。不带授权字段的 PUT 保留已存储的授权，带授权字段的 PUT 整体替换它。PUT 不能去掉授权，也不能给创建时没有授权的 Schedule 加上授权，否则返回 `400 invalid_vault_request`。这种情况下删除 Schedule。
- 只有你的应用能声明授权，Agent 的 `cron` 工具不能。

创建已启用的 Schedule、启用 Schedule，以及对已启用的 Schedule 做 PUT 时，按创建 Session 的规则检查授权；以 `enabled: false` 创建的 Schedule 在启用时才检查。Agent 看不到的 Vault 返回 `404`，已归档的 Vault 返回 `409 vault_archived`，凭据缺失或不唯一返回 `409`，`credential_bindings` 中不匹配的选择返回 `403 binding_denied`。每次触发时会再检查一次。其他行为：

- 每次触发新建的 Session，其 binding 在触发后 24 小时到期，不能延长。
- 撤销其中某个 Session 的 binding 只影响那个 Session，下一次触发照常新建 Session。要停止 Schedule，暂停或删除它，或者归档它使用的 Vault。
- 触发新建的 Session 不会自动删除，需要你自己删除。

管理端读取（GET 和列表）以 `vaultGrant` 返回已存储的授权：

```json
{
  "vaultGrant": {
    "isolation": "session",
    "vault_ids": ["vlt_…"],
    "credential_bindings": [],
    "external_user_ref": "user-42"
  }
}
```

`credential_bindings` 的每一项是 `{ "server_name", "credential_id" }`；没有发送 `external_user_ref` 时它为 `null`。

### API Session 里的 `cron` {#cron-in-api-sessions}

在通过 Sessions API 创建的 Session 中，Agent 可以用 `cron` 工具给自己安排工作。这不需要修改 Agent：保留 `cron` 的 Agent 都有这个能力。

- 投递固定为 `none`。要求 `announce` 会返回模型可见的错误。
- Agent 只能看到和修改在同一 Session 中创建的 Schedule。你的应用通过 Schedule 路由管理该 Agent 的全部 Schedule，包括这些。
- 目标只能是当前 Session（`current`，或指向它的 `session:<session_id>`）或 `isolated`，不论 Session 是否带 Vault 凭据或使用隔离模式。指向其他 Session 返回 `403 session_access_denied`，创建停用的 Schedule 时也一样。要在另一个 Session 中安排工作，就给那个 Session 发消息，让 Agent 在那里创建 Schedule。[渠道对话](#cron-in-channel-conversations)遵循同一条规则。
- 已经指向其他 Session 的 Schedule 不会投递。在那个 Session 未被归档或删除、本 Session 也未被删除期间，每次触发记为失败的 run，发送 `schedule.dispatch_failed`，其 `error_class` 为 `SCHEDULE_SESSION_ACCESS_DENIED`，Schedule 不会被暂停。`deleteAfterRun` 为 `true` 的，在那次触发后被删除，`schedule.dispatch_failed` 是它的最后一个事件。其中一种情况发生后，下一次触发按[目标 Session 被归档或删除时](#target-session-archived-or-deleted)和本列表最后一项暂停或删除它。你的应用可以通过 Schedule 路由暂停或删除它。Agent 只在那个 Session 是通过 API 创建、未被删除、不带 Vault 凭据也不是隔离模式的 Session 时能修改或暂停它，删除始终可用。再次启用返回 `403 session_access_denied`，本 Session 被删除后则返回 `409 origin_session_deleted`。
- 在带 Vault 凭据或 `isolation: "session"` 的 Session 中，`isolated` Schedule 每次触发新建一个 Session。带凭据时，它的 binding 从当前 Session 的根 binding 派生，凭据和到期时间都与当前 Session 相同。隔离模式下，它加入当前 Session 的隔离树。这样的 Schedule 只能有一条时间规则，相邻两次触发至少间隔 5 分钟，它创建的 Session 不能使用 `sessions_spawn`。
- `cron` 不接受任何凭据参数。Schedule 只使用当前 Session 已有的凭据。
- 在带凭据的 Session 中创建的 Schedule，在该 Session 的 binding 被撤销或过期时暂停。
- 当前 Session 被归档时，指向它的 Schedule 在下一次触发时以 `target_session_archived` 暂停。Session 带 Vault 凭据、且其 binding 同时已撤销或过期时，改以 `vault_binding_revoked` 或 `vault_binding_expired` 暂停，`deleteAfterRun` 为 `true` 的则被删除；见[目标 Session 被归档或删除时](#target-session-archived-or-deleted)。
- Session 被删除后，在其中创建的每个 Schedule 都会停下，与目标是什么、Session 是否带凭据或使用隔离模式无关。下一次触发不投递任何内容，Schedule 被暂停，`pauseReason` 为 `"origin_session_deleted"`；`deleteAfterRun` 为 `true` 的 Schedule 改为被删除。它在那次触发时才停下，不是在 Session 被删除的那一刻。再次启用返回 `409 origin_session_deleted`；改名、暂停和删除仍然可用。

### 被平台暂停 {#paused-by-the-platform}

触发时发现 Schedule 无法再运行，即凭据不可用、Agent 用 `cron` 创建它时所在的 API Session 已被删除，或目标 Session 已被归档或删除，就不执行 turn、不新建 Session，这次 run 记为 `skipped`，Schedule 被暂停。这次触发会发送 `schedule.skipped`，其 `data.reason` 是下表中的 `pauseReason` 值。`deleteAfterRun` 为 `true` 的 Schedule 不会被暂停，而是被删除；目标 Session 只是被归档、且 Vault binding（如有）仍可用时除外。被删除时，之后不会再有 `schedule.paused` 或 `schedule.deleted`：`schedule.skipped` 是唯一的事件。之后在 Agent 的 Schedule 列表里，它显示为 `completed: true`、`lastRunStatus: "skipped"`，GET 它会返回 `404`。被暂停的 Schedule，其读取响应带 `enabled: false` 和 `pauseReason`。`schedule.paused` webhook 在 `data.pause_reason` 中带同一个值。

| `pauseReason` | 原因 |
|---|---|
| `vault_binding_revoked`、`vault_binding_expired` | 被唤醒的 Session，或 Agent 用 `cron` 创建该 Schedule 时所在的 Session，其 binding 被撤销或已过期。 |
| `vault_grant_vault_not_found`、`vault_grant_vault_archived`、`vault_grant_credential_missing`、`vault_grant_credential_ambiguous`、`vault_grant_binding_denied` 及其他 `vault_grant_*` 值 | Schedule 的授权无法再创建 Session，例如 Vault 已被删除或归档。 |
| `origin_session_deleted` | Agent 用 `cron` 创建该 Schedule 时所在的 API Session 被删除。删除渠道对话的 Session 不会产生这个原因。 |
| `target_session_archived`、`target_session_deleted` | Schedule 指向的 Session 被归档或删除。见[目标 Session 被归档或删除时](#target-session-archived-or-deleted)。 |

遇到无法识别的 `pauseReason`，按被平台暂停处理。重新启用之前：

- `vault_binding_revoked` / `vault_binding_expired`：撤销和过期都不能恢复，启用会返回同一错误码的 `409`。删除这个 Schedule，为新的 Session 创建新的 Schedule。
- `origin_session_deleted`：启用返回 `409 origin_session_deleted`。请删除这个 Schedule。
- `target_session_archived` / `target_session_deleted`：启用返回 `403 session_access_denied`；Agent 在 API Session 中用 `cron` 创建、而那个 Session 之后已被删除的，返回 `409 origin_session_deleted`。API 不能取消归档或恢复这个 Session。请删除这个 Schedule。
- `vault_grant_*`：修好 Vault 或 credential 后再启用；启用时会重新检查授权。

被暂停的 Schedule 如果只有一个 `at` 时间且已经过去，启用后它不会运行，错过的那次也不会补跑。在同一次更新中同时发送新的、未来的 `at` 时间和 `enabled: true`，或者删除后重新创建。

超时这类瞬时错误只让这一次触发失败，不暂停 Schedule。Agent 已停止或已删除时，触发和其他 Schedule 一样以 `reason: "runtime_stopped"` 跳过，Schedule 不会被暂停。

## 覆盖 thinking 档位 {#override-the-thinking-level}

`agentTurn` payload 可以设置 `thinking`，在这个 Schedule 的 turn 中覆盖 Agent 的
`model.thinking`。允许值是 `off`、`low`、`medium`、`high` 和 `max`。实际调用的模型
仍然决定[可用档位](../reference/models.md#thinking-capabilities)，Schedule 通过
`payload.model` 选择模型时也一样。

::: code-group

```ts [TypeScript]
await client.updateSchedule(agentId, scheduleId, {
  payload: { kind: 'agentTurn', thinking: 'low' },
})

// 重新跟随 Agent 的 thinking 档位。
await client.updateSchedule(agentId, scheduleId, {
  payload: { kind: 'agentTurn', thinking: null },
})
```

```python [Python]
await client.update_schedule(agent_id, schedule_id, {
    "payload": {"kind": "agentTurn", "thinking": "low"},
})

# 重新跟随 Agent 的 thinking 档位。
await client.update_schedule(agent_id, schedule_id, {
    "payload": {"kind": "agentTurn", "thinking": None},
})
```

```bash [curl]
curl -sS --fail-with-body -X PUT "$ZOOWORK_BASE_URL/agents/$AGENT_ID/schedules/$SCHEDULE_ID" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"payload":{"kind":"agentTurn","thinking":"low"}}'

curl -sS --fail-with-body -X PUT "$ZOOWORK_BASE_URL/agents/$AGENT_ID/schedules/$SCHEDULE_ID" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"payload":{"kind":"agentTurn","thinking":null}}'
```

:::

| 更新值 | 结果 |
|---|---|
| 省略、空字符串或只有空白的字符串 | 保留已存储的覆盖值。 |
| `null` | 清除覆盖值，跟随 Agent 的档位。 |
| 一个档位 | 为后续触发设置覆盖值。 |

Schedule 写入会去掉新值首尾的空白，并转换为小写。早期的 `xhigh`、`minimal` 和
`adaptive` 分别归一为 `max`、`low` 和 `medium`。已有值读出后原样写回时保留原拼写；
只有新写入或改动的值才归一。其他非 null 的非法值返回 `400 invalid_request`。
这些宽松写法只适用于 Schedule payload；Agent 的 `model.thinking` 只接受五个精确档位
或 `null`。其他 payload kind 不使用 `thinking`。[Agent thinking](./agents.md#设置-thinking-档位)
中的平台安全覆盖和回复截断恢复规则也适用于定时 turn。

## 评价定时结果 {#evaluate-a-scheduled-result}

这个可选设置只评价 scheduled `agentTurn` 工作。它不是通用 Session outcome resource，也不同于 [Agent trajectories](../get-started/trajectories.md) 中由应用保存的 outcome label。

Outcome 指定 Agent 应产出什么，以及如何检查。Runtime 评价候选结果，把修改要求反馈给 Agent，再继续迭代，直到达到 iteration limit。使用具体条件：digest 的每条事实都带 source link，比只要求 digest “写得好”更容易检查。

创建或更新 schedule 时，把 `outcome` 加入 `agentTurn` payload：

::: code-group

```ts [TypeScript]
await client.updateSchedule(agentId, scheduleId, {
  payload: {
    kind: 'agentTurn',
    message: 'Summarise yesterday and include source links.',
    outcome: {
      description: 'Produce a digest containing source links.',
      evaluator: {
        type: 'rubric',
        rubric: { type: 'text', text: 'Every factual claim has a source link.' },
      },
      maxIterations: 3,
      publish: 'after_satisfied',
    },
  },
})
```

```python [Python]
await client.update_schedule(agent_id, schedule_id, {
    "payload": {
        "kind": "agentTurn",
        "message": "Summarise yesterday and include source links.",
        "outcome": {
            "description": "Produce a digest containing source links.",
            "evaluator": {
                "type": "rubric",
                "rubric": {"type": "text", "text": "Every factual claim has a source link."},
            },
            "maxIterations": 3,
            "publish": "after_satisfied",
        },
    },
})
```

```bash [curl]
curl -X PUT "$ZOOWORK_BASE_URL/agents/$AGENT_ID/schedules/$SCHEDULE_ID" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{
  "payload": {
    "kind": "agentTurn",
    "message": "Summarise yesterday and include source links.",
    "outcome": {
      "description": "Produce a digest containing source links.",
      "evaluator": {
        "type": "rubric",
        "rubric": { "type": "text", "text": "Every factual claim has a source link." }
      },
      "maxIterations": 3,
      "publish": "after_satisfied"
    }
  }
}'
```

:::

这个例子更新已有 schedule。创建时配置 outcome，则把同一份 `payload` 和 schedule ID、cadence 一起提交。它不是 session event。

| Outcome 字段 | 含义 |
|---|---|
| `description` | 必填目标，最多 4,096 个字符。 |
| `evaluator` | 必填 evaluator。本例用 inline `text` 的 `rubric`，最多 32,768 个字符。Rubric evaluator 可选 `model`。 |
| `maxIterations` | 默认 3，接受 1–5。 |
| `publish` | 默认 `after_satisfied`，或 `always` / `never`。评价和发布是独立决策。 |

`after_satisfied` 在结果被接受后发布；`always` 不等待接受就允许发布；`never` 不发布。修改迭代保持在同一个 logical run 内。通过 evaluator event 和 `outcome.evaluated` webhook 观察，再检查 run 的 terminal result。

| 结果 | Terminal run 行为 |
|---|---|
| `satisfied` | Succeeded。 |
| `needs_revision` | 还有 iteration 名额时继续评价下一次候选结果。 |
| `failed` 或 `max_iterations_reached` | Failed；默认 publication policy 不发布未接受结果。 |
| `interrupted` | Aborted。 |
| `evaluator_error` | 按 evaluator failure 失败处理，不把候选结果当作已接受。 |

更新时，省略 `payload.outcome` 保留已保存设置；`null` 显式清除 rendered default；object 替换完整 outcome 配置。Outcome 变更属于管理 API，不属于 Agent 自己使用的 scheduling tool。

当前评价支持 scheduled `agentTurn`，不支持普通 interactive session 或 heartbeat turn。`user.define_outcome` 不是合法 session event。File/reference rubric 和 subagent evaluator 不支持。Command evaluator 是另外的高级模式；本指南不使用 shell command 替换 inline rubric。

应用侧质量标签和 evaluation dataset 见 [Trajectories](../get-started/trajectories.md)。这些标签与 runtime outcome 是不同概念。
