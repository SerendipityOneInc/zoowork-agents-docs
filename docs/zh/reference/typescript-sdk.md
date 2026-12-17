---
title: TypeScript SDK 参考
description: 查询公共 API 的 TypeScript SDK 方法、thinking 类型、helper 和错误类。
source: /en/reference/typescript-sdk
source_hash: cd5d0eb9e7f64601e9dc905ac288cff4b01cc50489b7989192c76200ce48cf2b
---

# TypeScript SDK 参考

`@zoowork-ai/sdk` 导出的每一个符号，附带编译器看到的签名。

本参考适用于 TypeScript SDK **0.15.0+**。

这一页是参考手册。想看按任务组织的说明，从 [Agents](../build/agents.md)、[Sessions](../build/sessions.md)
或[快速开始](../get-started/quickstart.md)开始。

## 安装

```bash
pnpm add @zoowork-ai/sdk
```

```bash
npm install @zoowork-ai/sdk
```

包名是 `@zoowork-ai/sdk`。它**只发 ESM** ，编译目标是 ES2022，所以要在你的 `package.json` 里设
`"type": "module"`。

### 运行时

这个 SDK **没有任何运行时依赖** 。它只用平台自带的 `fetch`、Web Streams 和 `TextDecoder`，别的什么都不用，
所以这些东西存在的地方它都能跑：

| 运行时 | 说明 |
|---|---|
| Node.js 22 及以上 | 支持的 runtime，内置 `fetch` 和 `ReadableStream`。请使用所在版本线的最新安全版本，见[快速开始的前置条件](../get-started/quickstart.md#前置条件)。打过补丁的 Node.js 22 及以上版本也能直接运行快速开始的 `.mts` 文件，无需单独编译。 |
| Cloudflare Workers、Deno、Bun 及其他边缘运行时 | 从构造上就支持。SSE 解析器是照着 Web Streams 写的，不是 Node streams。 |
| 浏览器 | API Key 可访问你组织内的 Agent 和 Session。将 Key 保存在服务端，通过你自己的后端调用 ZooWork。 |

### 注入 `fetch`

`ZooworkConfig.fetch` 会替换掉客户端发出的每一个请求所用的 `globalThis.fetch`，SSE 流也包括在内。
用它来绑定某个运行时特有的 fetch、加埋点，或者在测试里返回预置响应。

```ts
const client = createZooworkClient({
  apiKey: process.env.ZOOWORK_API_KEY,
  fetch: async (input, init) => {
    const started = Date.now()
    const res = await fetch(input, init)
    console.log(`${init?.method ?? 'GET'} ${input} -> ${res.status} in ${Date.now() - started}ms`)
    return res
  },
})
```

签名是 `(input: string, init?: RequestInit) => Promise<Response>`。第一个参数永远是一个完整解析好的
URL 字符串，绝不会是 `Request` 对象。你提供的、用于流式的 fetch 必须返回一个带可读 `body` 的 `Response`。

## `createZooworkClient(config)`

```ts
function createZooworkClient(cfg?: ZooworkConfig): ZooworkClient
```

返回一个 `ZooworkClient`。不建立任何连接，不发出任何请求，缺少 API key 会在构造时抛错；
其余一切都留到第一次使用时才校验。用一个错的 key 构造客户端会成功；第一次调用才会以
`401` 失败。

```ts
import { createZooworkClient } from '@zoowork-ai/sdk'

const client = createZooworkClient({ apiKey: process.env.ZOOWORK_API_KEY })
```

客户端很轻。一个进程建一个，然后共用。

在 [ZooWork Platform](https://platform.zoowork.ai) 获取 API key 并充值，配置方法见 [Authentication](../get-started/authentication.md)。key 对应一个组织和 Project，但不能代替应用的终端用户授权。后端需要认证用户，并检查每次 Agent 和 Session 访问。

### `ZooworkConfig`

```ts
interface ZooworkConfig {
  apiKey?: string
  baseUrl?: string
  auth?: ZooworkAuth
  fetch?: (input: string, init?: RequestInit) => Promise<Response>
}
```

每个字段都是可选的；只要导出了 `ZOOWORK_API_KEY`，整个对象也可以省掉——
`createZooworkClient()` 是合法调用。

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `apiKey` | `string` | 否 | 从 ZooWork Platform 获取的 API key。取值顺序是这个选项，再到 `ZOOWORK_API_KEY`。 |
| `baseUrl` | `string` | 否 | API 的 base，**要带版本前缀** 。取值顺序：这个选项，然后 `ZOOWORK_BASE_URL`，然后是 `DEFAULT_BASE_URL`（`https://clawapi.ecap.gsmo.ai/service/v1`）。只有当你要指向另一套部署时才设置它。末尾的斜杠会被去掉；`/models`、`/agents/{id}/sessions` 这类路径会直接拼在后面。 |
| `auth` | `ZooworkAuth` | 否 | 进阶用法。这里传 `{ apiKey }` 等价于顶层的 `apiKey`；两个都传时以 `auth` 为准。见下。 |
| `fetch` | function | 否 | 默认是 `globalThis.fetch`。 |

### `ZooworkAuth`

```ts
type ZooworkAuth = { serviceToken: string } | { apiKey: string }
```

**公共 API 请求使用 `{ apiKey }`。** client 在每个请求中发送 `Authorization: Bearer <key>`，包括 SSE 请求。

```ts
auth: { apiKey: process.env.ZOOWORK_API_KEY! }
```

## 方法

`ZooworkClient` 的方法按下面的分组排列。凡是在线格式上嵌在 agent 下面的
东西——session、事件、审批、定时任务、`wake`、`exec`——第一个参数都是 `agentId`。skill registry
和 Environment 是顶层资源，一个都不带。

**模型**

| 方法 | 返回 | 做什么 |
|---|---|---|
| `listModels()` | `Promise<ModelInfo[]>` | 列出 key 可读取的模型目录。选择 `selectable` 不为 `false` 的 alias。 |

**Agent**

| 方法 | 返回 | 做什么 |
|---|---|---|
| `createAgent(input, idempotencyKey?)` | `Promise<AgentRecord>` | 创建一个 agent。返回的是**扁平的创建回执** ，不是读取投影。返回的 agent 处于停止状态。 |
| `listAgents(opts?)` | [`AgentPagePromise`](#listagentsopts) | 列出 key 的组织、Project 和 owner 范围内的 Agent，按 ID 访问也检查同样的范围。`opts.labels` 按 declared labels 筛选，`opts.page` 从 1 开始，每页 100 条。 |
| `getAgent(agentId)` | `Promise<AgentRecord>` | 读取一个 agent。返回的是**投影** ：配置在 `declared` 下，版本号在 `status.config_version`。 |
| `updateAgent(agentId, sections)` | `Promise<AgentRecord>` | PUT 你点名的 declared section，按 section 合并。每次配置写入都会 bump `config_version`，值相同也一样；只改 ownership 的写入不会。 |
| `deleteAgent(agentId)` | `Promise<void>` | 软删除该 agent。不会停止它。 |
| `startAgent(agentId)` | `Promise<{ warnings: string[] }>` | 把 `desired_state` 翻成 `running`。任何 session 调用之前都必须先做这一步。 |
| `stopAgent(agentId)` | `Promise<{ warnings: string[] }>` | 把 `desired_state` 翻成 `stopped`。 |
| `waitUntilRunning(agentId, opts?)` | `Promise<AgentRecord>` | 轮询 `status.desired_state`，直到它读到 `running`，然后把那份投影交给你。默认：30 秒预算，两次轮询间隔 500 毫秒。超时抛 `408`/`timeout`。 |
| `listAgentSkills(agentId, opts?)` | `Promise<AgentSkill[]>` | 列出已解析到这个 agent 上的 skill。 |
| `putAgentSkill(agentId, skillId, opts?)` | `Promise<{ config_version?: number; warnings?: string[] }>` | 为 key 可见的 Skill 创建或更新 assignment。见 [Skills](../build/skills.md)。 |
| `deleteAgentSkill(agentId, skillId)` | `Promise<void>` | 卸载一个 skill。 |

- [分享与安装 Agent](#agent-sharing)
- [Agent Apps](#agent-apps)

**渠道（已弃用）**

渠道已弃用，新的集成应[由后端接入聊天平台](../build/sessions.md#chat-platforms)。每个 Agent 在每个平台上有一个连接。不传 `account`，或者传 `'default'`；其他名称返回 `400 channel.account_invalid`。见[渠道](../build/channels.md)。

| 方法 | 返回 | 做什么 |
|---|---|---|
| `listChannels(agentId)` | `Promise<AgentChannel[]>` | 列出 Agent 的连接及其 `health` 和 `status`。 |
| `addChannel(agentId, input)` | `Promise<AgentChannel>` | 用 `config` 中的应用凭据连接 Slack、企业微信、飞书或钉钉。 |
| `updateChannel(agentId, platform, input?)` | `Promise<AgentChannel>` | 修改 `enabled`、`dm_policy` 或 `group_policy`，返回修改后的状态。 |
| `removeChannel(agentId, platform, opts?)` | `Promise<void>` | 移除该平台的连接；没有连接时也成功。 |
| `startChannelSetup(agentId, platform, input?)` | `Promise<ChannelSetupSession>` | 为 `feishu`、`wecom` 或 `weixin` 发起扫码 setup。 |
| `pollChannelSetup(agentId, platform, sessionId)` | `Promise<ChannelPollResult>` | 读取一个 setup 请求；观察到确认的那次 poll 会保存连接。 |
| `cancelChannelSetup(agentId, platform, sessionId)` | `Promise<void>` | 取消 setup 请求。 |
| `waitForChannelSetup(agentId, platform, sessionId, opts?)` | `Promise<ChannelPollResult>` | 轮询直到状态不再是 `pending`。默认 600 秒，按 `expires_in` 传入 `timeoutMs`。 |
| `startFeishuSetup` / `pollFeishuSetup` / `cancelFeishuSetup` / `waitForFeishuSetup` | 同上 | 上面四个引导配置方法的 Feishu 别名。 |

**Skill registry**

在支持 Project key registry 的部署上，具名 Project key 创建和修改自己 Project 的 `project` Skill；Default Project key 创建和修改组织共享的 `org` Skill。列表也包含可见但只读的记录。对无写权限的 ID 发布版本或删除时返回 `404 service_api.not_found`，不是所有 Platform key 调用都返回 404。部署核验和完整流程见 [Skills](../build/skills.md)。

| 方法 | 返回 | 做什么 |
|---|---|---|
| `uploadSkill(zip, opts)` | `Promise<SkillRecord>` | 提交 ZIP 和 metadata，创建 registry Skill。具名 Project 上传用 `project`；Default Project 上传用 `org`。旧 SDK 类型只接受 `org` 或 `personal`；已安装类型不包含 `project` 时，使用文档中的 multipart HTTP 请求。 |
| `uploadSkillVersion(skillId, zip, opts?)` | `Promise<SkillVersionRecord>` | 提交 ZIP，作为 registry Skill 的另一个版本。 |
| `listSkills(opts?)` | `Promise<SkillRecord[]>` | 列出 registry 记录，可使用名称查询 `q` 和从 1 开始的 `page`。 |
| `deleteSkill(skillId)` | `Promise<void>` | 请求删除 registry Skill。 |

**Session 与事件**

| 方法 | 返回 | 做什么 |
|---|---|---|
| `createSession(agentId, input, idempotencyKey?)` | `Promise<SessionRecord>` | 开一个 session。要求 agent 处于运行状态，否则 `409 agent_not_running`。 |
| `getSession(agentId, sessionId, opts?)` | `Promise<SessionRecord>` | 读取一个 session，可选带上落盘的会话记录。 |
| `getSessionModel(agentId, sessionId)` | `Promise<SessionModel>` | 读取 Session 的模型、thinking 档位、可写选项和两个版本号。 |
| `updateSessionModel(agentId, sessionId, update)` | `Promise<SessionModel>` | 修改[下一回合](../build/session-operations.md#session-model)的模型或 thinking 档位。 |
| `listSessions(agentId, opts?)` | `Promise<SessionRecord[]>` | 通过旧的数字分页通道列出一个 agent 的 session：按 `updated_at` 从新到旧，每页 50 条，`page` 从 1 开始。每一行都包含 `run_status`，但不包含 `status`。 |
| `listSessionPage(agentId, opts?)` | `Promise<SessionListPage>` | 选择带 filter 的 cursor 通道。第一次不传 cursor（SDK 会发送 `sls1:0`），之后传 `next_cursor`；`limit` 为 1–100。支持排除 channel、包含 surface、runtime mode、archive 和 deleted tombstone filter。cursor 不透明，并绑定 agent 和完整 filter scope。 |
| `archiveSession(agentId, sessionId)` | `Promise<{ session_id?: string; archived: boolean }>` | 盖上 `archived_at`。之后写入返回 `409 session_archived`，读取照常。先中断正在跑的回合。 |
| `deleteSession(agentId, sessionId)` | `Promise<void>` | 软删除这个 session（204），会先取消正在跑的回合。会话记录和事件为审计保留。 |
| `postEvents(agentId, sessionId, events)` | `Promise<{ events: { id?: string \| null; type?: string; accepted?: boolean; [k: string]: unknown }[] }>` | 往 session 里写入 user 或 system 事件；被接受的事件以完整事件对象回显。 |
| `listEvents(agentId, sessionId, opts?)` | `Promise<SessionEvent[]>` | 读取统一事件日志，你自己的输入也在里面。**一次调用只返回一页。** |
| `listEventsPage(agentId, sessionId, opts?)` | `Promise<SessionEventPage>` | 同一页，但带 `hasMore`/`nextCursor`——手动翻页的原语。 |
| `listAllEvents(agentId, sessionId, opts?)` | `Promise<SessionEvent[]>` | 跟着服务端的游标拿到全部持久事件。要全量就用它，别自己给 `listEvents` 翻页。 |
| `streamEvents(agentId, sessionId, opts?)` | `AsyncGenerator<SessionEvent>` | 通过 SSE 流式读取持久事件，可用 `cursor` 续传。 |

**应用执行的 custom tools**

| 方法 | 返回 | 做什么 |
|---|---|---|
| `listCustomToolCalls(agentId, { status: 'pending' })` | `Promise<CustomToolCallRecord[]>` | 恢复一个 agent 下待处理的应用执行调用。filter 只接受 `pending`。 |
| `resolveCustomToolCall(agentId, callId, input)` | `Promise<CustomToolCallRecord>` | 提交 1–16 个 text、JSON 或 base64 image 结果 block。`202` 且 `signaled: true` 只表示投递已接受；run 消费前记录仍可能是 pending。 |

**审批**

| 方法 | 返回 | 做什么 |
|---|---|---|
| `listApprovals(agentId, opts?)` | `Promise<ApprovalRecord[]>` | 列出等待决定的工具调用。`opts.status` 只能省略或传 `'pending'`，因此不会返回已处理的记录。这套 REST 资源和 `user.tool_confirmation` 事件通路相互独立。 |
| `resolveApproval(agentId, approvalId, input)` | `Promise<ApprovalRecord>` | 用 `decision` 处理一条审批，取值是 `allow-once`、`allow-always` 或 `deny`；其他取值返回 400。可选的 `resolvedBy` 记录是谁做出的决定。`202` 且 `signaled: true` 时记录仍可能是 pending；执行进度继续从事件流读取。见[权限策略](../build/permissions.md)。 |

**System prompt**

| 方法 | 返回 | 做什么 |
|---|---|---|
| `getSystemPrompt(agentId)` | `Promise<SystemPromptInfo>` | 声明的 system-prompt pin 和实际生效的渲染模板。新建的 agent 生来就 pin 在当前 active 的平台版本上；`declaration: null` 表示一个模板机制落地之前的老 agent，仍走 virtual legacy 行为。 |
| `previewSystemPrompt(agentId, input)` | `Promise<SystemPromptPreview>` | 按你给的运行时事实装配出完整 prompt，不碰任何 session——确定性输出，`transcript` 恒为 `[]`，`slot_hashes` 里每个模板 slot 一个哈希。输入有六个必填字段，少任何一个都会返回一个点名该字段的 400：`config_version`（必须是 agent 当前版本，否则 `409 config_version_changed`）、`now_ms`、`session_id`、`model_display`、`workspace_dir` 和 `tool_names`。`channel`、`chat_type`、`session_key`、`subagent` 是可选的。 |
| `upgradeSystemPrompt(agentId, input)` | `Promise<SystemPromptUpgrade>` | 唯一能挪 pin 的写入。`expected_config_version` 是必填的 CAS（过期是 `409 config_version_changed`——先读新值再升级）；省略 `template_version` 就升到当前 active 的平台版本。200 回执带新的 `config_version`。需要 2026-08-14 或更新的网关——更老的部署在这条 `{id}:verb` 语法的路由上回网关 404。 |

**Artifacts**

Artifact 由 agent 自己循环内的工具（例如 `deliver_files`）发布；这些方法管理它发布出来的东西。
对一个 agent 的第一次 artifact 调用会多花一次 `getAgent()`，之后按 agent 缓存。如果这个 agent
的投影里没有 ownership，这一步会抛出 `status: 500`、`type: 'ownership_unavailable'` 的
`ZooworkError`——它是本地合成的，没有任何服务端响应能解释它。

| 方法 | 返回 | 做什么 |
|---|---|---|
| `listArtifacts(agentId, opts?)` | `Promise<ArtifactPage>` | 一次一页（`{artifacts, page, has_more}`）——而且和 `listEvents` 不同，`has_more` 会告诉你截断了。`limit` 默认 50、上限 100；用 `sessionId`、`sourcePath`、`createdBefore` 过滤。 |
| `getArtifact(agentId, artifactId)` | `Promise<ArtifactRecord>` | 一行 artifact。它的 `status` 是 `pending`、`ready`、`failed` 或 `deleted`，只有 `ready` 的行才带得出一个可解析的 `url`。外部 id 和未知 id 都是 404。 |
| `downloadArtifact(agentId, artifactId)` | `Promise<{ artifact_id?: string; url?: string }>` | 为 `ready` artifact 返回访问 URL，将它作为 bearer capability 保管。resolver URL 检查删除状态和 access version；已签发的 object-store presigned URL 不保证在删除时立即撤销。每次调用不一定更换 URL。未 finalize 的行返回 `409 artifact_not_ready`。见[文件与产物](../build/files.md)。 |
| `deleteArtifact(agentId, artifactId)` | `Promise<ArtifactRecord>` | 删除一个 artifact，返回引擎留下的那行。 |

**自动化：定时任务与 wake**

| 方法 | 返回 | 做什么 |
|---|---|---|
| `listSchedules(agentId)` | `Promise<ScheduleRecord[]>` | 这个 agent 的定时任务。列表返回的是调度器自己的 describe 形状，上面再合并一层 camelCase 投影——防御性地读。 |
| `createSchedule(agentId, input, idempotencyKey?)` | `Promise<ScheduleRecord>` | 创建一个定时任务。`201`，回执包含公共 `schedule_id` 和兼容用的 deprecated `schedule_name`，不是完整定义。`stopAgent()` 和 `deleteAgent()` 之后定时任务仍然保留定义，Agent 没有运行期间它的触发会以 `runtime_stopped` 原因跳过；得你自己删。 |
| `getSchedule(agentId, scheduleId)` | `Promise<ScheduleRecord>` | 读取一个定时任务，用的是 camelCase 的读取词表。使用公共 `schedule_id`；触发节奏从规范化的 projection 读取。 |
| `updateSchedule(agentId, scheduleId, update)` | `Promise<ScheduleRecord>` | 替换定义。要改触发节奏就发 `schedule`，绝不要把读到的 `scheduleSpec` 发回去——那个会返回 `200` 然后被静默忽略。SDK 会把六个被拒的字段全部剥掉，所以「读出来、改一改、再写回去」这套在 JavaScript 里也能成立。 |
| `deleteSchedule(agentId, scheduleId)` | `Promise<void>` | 删除一个定时任务。和 `updateSchedule` 一样，它不提供跨超时的幂等保证——超时之后靠列出来对账，不要盲目重试。 |
| `triggerSchedule(agentId, scheduleId)` | `Promise<{ schedule_name?: string; triggered: boolean }>` | 请求对已启用的 schedule 额外执行一次。disabled schedule 即使返回 `triggered: true` 也会被跳过；回执不是运行结果。 |
| `listScheduleRuns(agentId, scheduleId, opts?)` | `Promise<ScheduleRun[]>` | 过去的触发记录，从新到旧。`limit` 默认 20，上限 100。行有两种形状——按 `source` 分支。 |
| `wake(agentId, input)` | `Promise<WakeResult>` | 往 agent 的 heartbeat 队列里塞一条提醒。`next-heartbeat`（默认）只写入待处理记录；`now` 还会去踢 heartbeat 定时任务，没有启用 heartbeat 时返回 `409`。还有第三个选项 `deliverToUser: false`，让这条提醒只留在 agent 自己的推理里。`WakeResult` 是 `{ mode, queued, triggered }`；`triggered` 只在 `now` 模式下有意义，表示 heartbeat 到底有没有被踢起来。 |

`ScheduleInput` 有三个必填字段。`schedule_id` 由你自己取，要匹配
`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`——用同一个 id 但**不同的**定义再创建一次是 `409`。
`schedule` 是触发节奏。本例使用 `payload.kind: 'agentTurn'`。管理 HTTP parser 还接受 `systemEvent` 和 `command`，但执行方式及调用方限制不同。按 [Schedules](../build/schedules.md) 使用，不要把三种 kind 视为可互换。

```ts
await client.createSchedule(agentId, {
  schedule_id: 'daily-digest',
  schedule: { kind: 'cron', expr: '0 9 * * *', tz: 'Asia/Shanghai' },
  payload: { kind: 'agentTurn', message: 'Summarise yesterday.' },
  sessionTarget: 'isolated',
})
```

可选字段是 `sessionTarget`、`delivery`、`enabled`、`deleteAfterRun` 和 `jobKind`。
`sessionTarget` 决定这个回合在哪里跑：不填或传 `'isolated'`，每次触发都开一个新 session；
传 `session:<id>` 则打到这个 agent 已有的某个 session 上。它在创建之后**不可变**。

后续操作使用 create、get 和 list 响应中的公共 `schedule_id`。旧 projection 还可能带 `name` 和全限定 `scheduleId`；它们是兼容字段，不是首选的公共 ID。触发节奏可从 `scheduleSpec.cronExpressions[0]` 读取，execution target 反映在 `execution.kind` 中。不要把读取投影直接发回作为 create/update 输入。

`updateSchedule` 拒收六个字段，既是编译错误，运行时也会再剥一遍。其中两个就是刚说的读取形状：
`scheduleSpec` 和 `sessionTarget`。另外四个——`execution`、`originMetadata`、`contextSnapshot`
和 `creatorPrincipalRef`——由服务端派生，会返回
`400 execution, originMetadata, creatorPrincipalRef, and contextSnapshot are server-derived`。
这六个全都是 `getSchedule()` 会交给你的东西，所以手写的读改写往返需要这份清单，走 SDK 则不需要。

**Exec**

| 方法 | 返回 | 做什么 |
|---|---|---|
| `exec(agentId, args)` | `Promise<ExecResult>` | 在 agent 的沙箱里跑一条 argv——不是 shell 字符串——cwd 固定为 `/workspace`。**非零退出码依然是 HTTP 200** ：这个 promise 会 resolve，所以要自己看 `exit_code`。它要求 agent 级的沙箱和一份已渲染的配置：session 级的 agent 是 `409 exec_requires_agent_scope`，没渲染过的是 `409 exec_config_not_ready`。 |
| `uploadFile(agentId, path, content)` | `Promise<UploadFileResult>` | 通过 `exec` 把 `Uint8Array`、`ArrayBuffer`、`Blob` 或字符串复制到 agent 的 `/workspace`，在沙箱内校验 SHA-256 后返回 `{ path, size, sha256 }`。相对 `path` 以 `/workspace` 为基准。适合几 MB 以内的文件，沙箱要求与 `exec` 相同。见[文件](../build/files.md#send-a-file-to-the-agent)。 |

命令的默认超时是 300 秒，`stdout` 和 `stderr` 各自在 200,000 字符处截断。这两条限制都不会以错误的
形式告诉你，所以一条跑得久、或者话很多的命令，回来的样子和一条短命令没有区别。

**Environment**

Platform key 不能调用根 `/environments` 路由，这些方法返回 404。Agent 无需创建 Environment 就可以使用托管的默认 sandbox。下表保留 SDK 契约；可用性见 [Environments](../build/environments.md)。

| 方法 | 返回 | 做什么 |
|---|---|---|
| `listEnvironments(opts?)` | `Promise<EnvironmentRecord[]>` | 列出 Environment 记录，可使用从 1 开始的 `page`。 |
| `getEnvironment(environmentId)` | `Promise<EnvironmentRecord>` | 读取一个 Environment 记录。 |
| `createEnvironment(input, idempotencyKey?)` | `Promise<EnvironmentRecord>` | 提交 Environment 定义和初始配置。 |
| `archiveEnvironment(environmentId)` | `Promise<EnvironmentRecord>` | 请求归档 Environment。 |
| `createEnvironmentVersion(environmentId, config, idempotencyKey?)` | `Promise<EnvironmentVersionRecord>` | 为 Environment 提交另一个配置版本。 |
| `getEnvironmentVersion(environmentId, version, opts?)` | `Promise<EnvironmentVersionRecord>` | 读取一个版本，可以用 `opts.resourceClass` 选择 `starter`、`pro` 或 `ultra`。 |

**Vault（beta）**

需要 SDK 0.15.0+ 和 Platform API key。见 [Vault（beta）](#vault-beta)。

| 方法 | 返回 | 作用 |
|---|---|---|
| `createVault`、`listVaults`、`getVault`、`updateVault`、`archiveVault`、`deleteVault` | `Promise<VaultRecord>`、`Promise<VaultPage>` 或 `Promise<void>` | 在 key 的 scope 内管理 org 或 project Vault。 |
| `createVaultCredential`、`listVaultCredentials`、`getVaultCredential`、`updateVaultCredential`、`archiveVaultCredential`、`deleteVaultCredential` | `Promise<VaultCredentialRecord>`、`Promise<VaultCredentialPage>` 或 `Promise<void>` | 管理 Vault 中的 MCP credential。响应从不包含 secret。 |
| `validateVaultCredential(vaultId, credentialId)` | `Promise<VaultCredentialValidation>` | 探测该 credential 对应的 MCP Server。 |
| `revokeSessionVaultBinding(agentId, sessionId, opts)` | `Promise<VaultBinding>` | 让某个 Session 不能再使用它的 Vault credential。 |
| `createVaultOffboarding(input, opts)`、`getVaultOffboarding(offboardingId)` | `Promise<VaultOffboarding>` | 在后台 revoke 离开用户的 Session，并报告进度。 |

只有下面单独成节的方法需要补充签名以外的行为。其余方法都是表格中描述的一次调用操作。

下面所有代码片段都假设：

```ts
import { createZooworkClient } from '@zoowork-ai/sdk'

const client = createZooworkClient({ apiKey: process.env.ZOOWORK_API_KEY })
```

---

### `listModels()`

```ts
listModels(): Promise<ModelInfo[]>
```

没有参数。以扁平数组返回运行时的模型目录；SDK 同时接受裸数组和 `{ models: [...] }` 两种线格式，
交给你的永远是一个数组。

```ts
const models = await client.listModels()
const selectable = models.filter((model) => model.selectable !== false)
const primaryDefault = selectable.find((model) => model.default_for?.includes('model'))
console.log(selectable.length, primaryDefault?.model) // order is not a preference; select by default_for
```

```json
[
  {
    "model": "litellm/gpt-5.6-terra",
    "display_name": "GPT-5.6 Terra",
    "family": "openai",
    "api": "openai-responses",
    "lifecycle_status": "active",
    "selectable": true,
    "revision": 3,
    "default_for": ["model"]
  }
]
```

把 `model` 的值原样传进 `resource.model.primary`。不要把别名背后那个真实的 provider 模型名写死在代码里。只能选择 `selectable` 不为 `false` 的条目。lifecycle row 可能在禁止新选择后继续保留，供已有 Agent 引用；新选择会返回 `409 model_not_selectable`。存在 `expired_fallback_to` 时，它给出替代 alias。

---

### `createAgent(input, idempotencyKey?)`

```ts
createAgent(
  input: { resource: AgentResource; ownership?: Ownership },
  idempotencyKey?: string,
): Promise<AgentRecord>
```

| 参数 | 类型 | 说明 |
|---|---|---|
| `input.resource` | `AgentResource` | 配置。`name` 必填。 |
| `input.ownership` | `Ownership` | 创建 Agent 时不要传。公共网关从 key 派生 ownership。 |
| `idempotencyKey` | `string` | 作为 `Idempotency-Key` 头发送。你不传它时，这个头完全不会出现。 |

返回**创建回执** ：一个扁平对象，带 `agent_id`、顶层的 `config_version`、`ownership` 和
`resolved_skills`。它不带 `declared`，也不带 `status`。

```ts
const created = await client.createAgent(
  {
    resource: {
      name: 'research-agent',
      model: { primary: 'litellm/gpt-5.6-terra' },
    },
  },
  'provision-research-agent-1',
)

console.log(created.agent_id, created.config_version) // "agt_...", 1
```

新建的 agent 是**停止** 的：没先调 `startAgent()` 就 `createSession()`，就是
`409 agent_not_running`。见[快速开始](../get-started/quickstart.md)。

这份回执上的 `config_version` 立刻就会过期——回执写着 `1`，紧接着一次 `getAgent()` 常常已经是
`3` 了。见[错误处理](./errors.md)。

---

### `listAgents(opts?)` {#listagentsopts}

```ts
listAgents(opts?: AgentListParams): AgentPagePromise

interface AgentListParams {
  labels?: Record<string, string>
  page?: number
}
interface AgentPage extends AsyncIterable<AgentRecord> {
  readonly data: AgentRecord[]
  readonly page: number
  readonly page_size: number
  readonly total: number
  readonly next_page: number | null
  hasNextPage(): boolean
  getNextPage(): Promise<AgentPage>
  iterPages(): AsyncIterableIterator<AgentPage>
}
interface AgentPagePromise extends Promise<AgentPage>, AsyncIterable<AgentRecord> {}
```

`await` 请求得到一页；直接对请求使用 `for await` 则按需读取所有匹配的 agent。
已经获取的分页对象也支持异步迭代和 `iterPages()`。

```ts
const page = await client.listAgents({ labels: { app: 'support' } })
console.log(page.data, page.total, page.next_page)
if (page.hasNextPage()) {
  const next = await page.getNextPage()
  console.log(next.data)
}

for await (const agent of client.listAgents({ labels: { app: 'support' } })) {
  console.log(agent.agent_id)
}
```

`data` 只包含当前页。`page`、`page_size` 和 `total` 来自 API；SDK 根据它们计算 `next_page`，
它是数字页码，末页为 `null`。页码从 1 开始，每页固定 100 条，没有 `limit` 选项或字符串游标。
`getNextPage()` 保留 label 筛选条件，没有下一页时会抛错。退出循环后不再请求后续页面。
HTTP 失败、分页信息无效或响应页码未前进都会使操作抛错。并发新增或删除可能使页面内容移动；
遍历不提供快照保证。

**迁移：**只读一页时，将 `const agents = await client.listAgents(opts)` 改成
`const { data: agents } = await client.listAgents(opts)`。读取所有匹配项则使用 `for await`。
完整示例见[列出你的 agent](../build/agents.md#列出你的-agent)。

---

### `getAgent(agentId)`

```ts
getAgent(agentId: string): Promise<AgentRecord>
```

返回**读取投影** ，它和创建回执是两种不同的形状：配置在 `declared` 下，版本号在 `status.config_version`，
没有顶层的 `config_version`，也没有顶层的 `name`。

```ts
const agent = await client.getAgent(agentId)

console.log(agent.declared?.name)            // 'research-agent'
console.log(agent.status?.desired_state)     // 'running'
console.log(agent.status?.config_version)    // 3
```

写一个同时覆盖两种形状的访问器，然后到处用它：

```ts
import type { AgentRecord } from '@zoowork-ai/sdk'

const configVersion = (a: AgentRecord): number | undefined =>
  a.status?.config_version ?? a.config_version
```

未知、已软删除或超出 key 范围的 Agent ID 返回 404。公共 Agent 路由使用
`service_api.not_found`，判断时同时保留 HTTP status。见 [Errors](./errors.md)。

---

### `updateAgent(agentId, sections)`

```ts
updateAgent(agentId: string, sections: Record<string, unknown>): Promise<AgentRecord>
```

PUT 你点名的那些 declared section，返回读取投影。

**你没写的 section 会被保留。** 普通对象 section 合并一层，嵌套值、数组与标量整体替换。
例如已有 labels 为 `{ tier: 'free', region: 'apac' }`，只更新 tier 会保留 region。

```ts
const updated = await client.updateAgent(agentId, { labels: { tier: 'paid' } })

console.log(updated.declared?.name)   // unchanged - `name` was not in the body
console.log(updated.declared?.labels) // { tier: 'paid', region: 'apac' } - shallow merge
```

连这条规则都有例外，就是 `tool_policy` 和 `system_prompt`：任何点到它们的 PUT 都会整体替换。
见[工具](../build/tools.md)。

**配置写入会增加 `config_version`，即使值相同；仅修改 ownership 时不会。** 在 `sections` 中加入正整数
`expected_config_version`，即可让版本校验与写入原子执行。用
`agent.status?.config_version ?? agent.config_version` 读取版本；不匹配时返回
`409 active_config_changed`，配置保持不变。重新读取并计算改动后再重试，前置条件本身不会写入 `declared`。
省略该字段则按后写覆盖先写的方式无条件更新。见[更新示例](../build/agents.md#只更新自己读取的版本)和[错误处理](./errors.md)。

PUT 请求体里出现 `skills`、`credentials` 以及未知字段，都返回 `400`。

---

### `deleteAgent(agentId)`

```ts
deleteAgent(agentId: string): Promise<void>
```

软删除该 Agent，首次 204 成功时 resolve 不带值。公共 API 重复删除返回 404，处理条件见[错误与重试](./errors.md#什么可以安全重试)。删除之后，`getAgent()` 返回 `404 not_found`。

它**不会** 停止 agent、不会取消正在跑的 workflow、不会删除定时任务、也不会释放 sandbox——
先停再删。见 [Agents](../build/agents.md)。

---

### `startAgent(agentId)`

```ts
startAgent(agentId: string): Promise<{ warnings: string[] }>
```

把 `desired_state` 翻成 `running`。这是 `createSession()` 和 `postEvents()` 的前置条件。

```ts
const { warnings } = await client.startAgent(agentId)
console.log(warnings)
// [] 或后续处理的提示信息
```

**成功回执中的 `warnings` 是提示信息，不是失败。** 是否出现取决于部署，不是每次必有。
非 2xx 和网络错误仍会抛出，不会被转换成 warnings。见 [Agents](../build/agents.md)。

然后等 `status.desired_state === 'running'`，永远不要等 `status.actual_state`。这个等待本身
就是一个方法——不要自己写这个循环：

```ts
const agent = await client.waitUntilRunning(agentId)
console.log(agent.status?.desired_state) // 'running'
```

```ts
waitUntilRunning(
  agentId: string,
  opts?: { timeoutMs?: number; intervalMs?: number; signal?: AbortSignal },
): Promise<AgentRecord>
```

| 参数 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `opts.timeoutMs` | `number` | `30_000` | 等待 running 状态的最长时间。 |
| `opts.intervalMs` | `number` | `500` | 两次轮询之间的间隔。 |
| `opts.signal` | `AbortSignal` | 无 | 取消这次等待，正在飞的那个请求也一起取消。 |

它轮询 `getAgent()`，拿第一份读到 `running` 的投影 resolve。超时时抛出一个 `status: 408`、
`type: 'timeout'` 的 `ZooworkError`；被 abort 时是 `status: 0`、`type: 'aborted'`。
**这两个都是本地合成的** ——服务端从来不会发它们，而且这次 abort 不会漏出一个 `DOMException`。

---

### `stopAgent(agentId)`

```ts
stopAgent(agentId: string): Promise<{ warnings: string[] }>
```

把 `desired_state` 翻成 `stopped`，warnings 的行为和 `startAgent()` 一样。停止之后，对这个 agent 调
`createSession()` 返回 `409 agent_not_running`。

```ts
const { warnings } = await client.stopAgent(agentId)
```

stop 请求可能先写入 desired state，后续步骤才失败。超时或 HTTP 错误后，先用 `getAgent()` 读取状态，再决定是否重试。不能把失败回执当成状态完全没变。

---

### `listAgentSkills(agentId, opts?)`

```ts
listAgentSkills(agentId: string, opts?: { verbose?: boolean }): Promise<AgentSkill[]>
```

| 参数 | 类型 | 说明 |
|---|---|---|
| `opts.verbose` | `boolean` | 发送 `?verbose=true`，会把不可用的和被排除的条目也一起返回。 |

返回已解析并合并到这个 Agent 上的 Skills。SDK 会自动拆开 `{ skills: [...] }` 响应信封。

```ts
const skills = await client.listAgentSkills(agentId)
console.log(skills.length, skills.map((s) => s.name).slice(0, 5))
```

Global Skills 默认参与解析，除非 `include_global_skills` 为 `false`。添加 assignment 前，先读取解析后的列表，检查条目是否 eligible。

---

### `putAgentSkill(agentId, skillId, opts?)`

```ts
putAgentSkill(
  agentId: string,
  skillId: string,
  opts?: { enabled?: boolean; versionPin?: number | null },
): Promise<{ config_version?: number; warnings?: string[] }>
```

| 参数 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `opts.enabled` | `boolean` | `true` | 在请求体里作为 `enabled` 发送。 |
| `opts.versionPin` | `number \| null` | `null` | 在请求体里作为 `version_pin` 发送。 |

```ts
const { config_version } = await client.putAgentSkill(agentId, 'skl_yourown', { enabled: true })
```

Skill 必须在 key 的可见范围内：global Skill、同组织的组织级 Skill、同组织且同 named Project 的 Project Skill，或者 owner 匹配且 org 为空或相同的 personal Skill。未知或不可访问的 ID 返回 404。Registry 内容管理是另一项操作，在支持的部署上按 key 对应的写权限执行。

更新 assignment 后，调用 `listAgentSkills()` 确认解析出的版本及 eligibility。

---

### `deleteAgentSkill(agentId, skillId)`

```ts
deleteAgentSkill(agentId: string, skillId: string): Promise<void>
```

删除显式 assignment，resolve 时不带任何值。可见范围检查和 `putAgentSkill()` 相同。删除 global Skill 的 assignment 会恢复它的默认行为，不会从 global catalog 删除 Skill。需要排除它时，设置 `enabled: false` 的 assignment。

```ts
await client.deleteAgentSkill(agentId, 'skl_yourown')
```

---

### `createSession(agentId, input, idempotencyKey?)`

```ts
createSession(agentId: string, input: SessionCreateInput, idempotencyKey?: string): Promise<SessionRecord>

interface SessionCreateInput {
  initial_events?: OutboundEvent[]
  metadata?: Record<string, unknown>
  runtime_mode?: 'active'
  idle_compaction?: boolean | null
  isolation?: 'shared' | 'session' // 0.15.0+
}
```

| 参数 | 类型 | 说明 |
|---|---|---|
| `input.initial_events` | `OutboundEvent[]` | 只接受 `user.message`，最多 50 条。传了就会立刻启动第一个回合。 |
| `input.metadata` | object | 随 session 存下来的任意 JSON，`getSession()` 会原样回显。没有任何东西会解释它。之后你没法再往里加。 |
| `input.isolation` | `'shared' \| 'session'` | 在 Session 的整个生命周期内固定。不带 Vault 字段时省略为 `shared`。`session` 让该 Session 拥有自己的 workspace、Memory 和 Artifact；见 [Session 隔离](../build/per-user-agents.md#session-isolation)。 |
| `idempotencyKey` | `string` | 作为 `Idempotency-Key` 头发送。带 Vault 字段时必填。 |

Vault 字段（`vault_ids`、`credential_bindings`、`external_user_ref`、`vault_binding_options`）使用第二个 overload；见[带 Vault 字段的 `createSession`](#createsession-with-vault-fields)。

```ts
const session = await client.createSession(
  agentId,
  {
    initial_events: [{ type: 'user.message', content: 'Summarize this brief.' }],
    metadata: { source: 'my-app' },
  },
  `chat-${incomingMessageId}`,
)

console.log(session.session_id)  // "0123456789abcdef0123456789abcdef"
console.log(session.session_key) // "api:0123456789abcdef0123456789abcdef"
console.log(session.status)      // "running"
```

`session_id` 是 opaque string。不要要求它带资源前缀；`api:` 属于 `session_key`。
创建回执包含 `status: "running"`，不包含 `run_status`。需要最近一次 run 的状态时，读取之后的
`getSession()` 响应或 `listSessions()` 结果里的 `run_status`。

agent 必须处于运行状态。对一个已停止的 agent 调用，会抛出 `ZooworkError`，`status: 409`，
`type: 'agent_not_running'`。

幂等 key 要从你自己系统里稳定的东西派生，绝不要用调用时现生成的值。见[错误处理](./errors.md)。

---

### `getSession(agentId, sessionId, opts?)`

```ts
getSession(
  agentId: string,
  sessionId: string,
  opts?: { history?: boolean; limit?: number },
): Promise<SessionRecord>
```

| 参数 | 类型 | 说明 |
|---|---|---|
| `opts.history` | `boolean` | 只有 `true` 会被发送，形如 `?history=true`。会带上落盘的会话记录。 |
| `opts.limit` | `number` | 取最近多少行会话记录。服务端默认 100，最大 500。只在 `history: true` 时有意义。 |

```ts
import { messageText } from '@zoowork-ai/sdk'

const s = await client.getSession(agentId, sessionId, { history: true, limit: 20 })

console.log(s.run_status)  // 'succeeded'  <- 最近一次 run 的状态
console.log(s.status)      // null         <- 旧字段

for (const row of s.history ?? []) {
  if (row.entry_type !== 'message') continue
  console.log(row.seq, messageText(row.entry.message))
}
```

---

### `postEvents(agentId, sessionId, events)`

```ts
postEvents(
  agentId: string,
  sessionId: string,
  events: OutboundEvent[],
): Promise<{ events: { id?: string | null; type?: string; accepted?: boolean; [k: string]: unknown }[] }>
```

往一个已存在的 Session 里写事件。返回 `202`，每个事件对应一条记录，SDK 会自动拆开响应信封；
列表缺失时返回 `[]`。被接受的事件返回的就是历史里将出现的完整事件对象（带 `seq`）；未被接受的
仍是 `{ id, type, accepted: false }` 回执。

写入路径接受五种类型：`user.message`、`user.interrupt`、`system.message`、
`user.tool_confirmation` 和 `user.custom_tool_result`。最后一种是
`resolveCustomToolCall()` 的事件形式替代方案；见[工具](../build/tools.md#应用执行的自定义工具)。

```ts
await client.postEvents(agentId, sessionId, [
  { type: 'user.message', content: 'What is my display name?' },
])
```

`accepted` 的意思是这个事件进了队列，不是说一个回合结束了。回合的结束点是 `run.finished`。

**对一个正在跑的 run 发 `user.interrupt` 会中止它** ：响应带 `accepted: true`，这个 run 以
`run.finished` 结束，其 `payload.status` 是 `aborted`。

```ts
const r = await client.postEvents(agentId, sessionId, [{ type: 'user.interrupt' }])
console.log(r.events[0]?.accepted)
```

没有 run 在跑的时候，`user.interrupt` 返回 `accepted: false`。**这是一次 no-op，不是错误** ——
不抛任何异常，也没有什么要你处理。

**`system.message` 会在下一个回合到达模型** ，走的是带外通道，而且它的正文放在 `text` 里，
不是 `content`。见[事件](../build/events.md)。

给每个事件带一个 `idempotency_key`（任何稳定字符串），超时后重试的 `postEvents` 就不会把同一条消息投递两次。

---

### `listEvents(agentId, sessionId, opts?)`

```ts
listEvents(
  agentId: string,
  sessionId: string,
  opts?: { cursor?: string; types?: string[]; limit?: number },
): Promise<SessionEvent[]>
/** @deprecated */
listEvents(
  agentId: string,
  sessionId: string,
  opts: { after?: number; types?: string[]; limit?: number },
): Promise<SessionEvent[]>
```

| 参数 | 类型 | 说明 |
|---|---|---|
| `opts.cursor` | `string` | 页游标——上一页的 `nextCursor` 或某个流式事件的 `cursor`。列表返回的事件不带单条 cursor。 |
| `opts.after` | `number` | 废弃的 overload。它走 engine-only 通道，编号和统一历史的 `seq` 不同，也不含你自己发的 input，所以不要把 `event.seq` 传进来。只用于旧的 engine-only 通道位置，不能和 `cursor` 同时传。 |
| `opts.types` | `string[]` | 服务端过滤，用逗号拼到 `?types=` 上。 |
| `opts.limit` | `number` | 服务端默认 100，最大 500。 |

每一条都会过一遍 `normalizeEvent()`，所以 REST 和 SSE 交给你的是完全相同的 `SessionEvent` 形状。

```ts
const events = await client.listEvents(agentId, sessionId, { types: ['user.message', 'agent.assistant'] })
```

::: warning 一次调用只返回一页
服务端默认返回 100 个事件、最多 500 个，而 `listEvents` 只返回一页——分页字段被丢掉了。
`listEventsPage` 是保留分页字段的同一个调用：

```ts
listEventsPage(
  agentId: string,
  sessionId: string,
  opts?: { cursor?: string; types?: string[]; limit?: number },
): Promise<{ events: SessionEvent[]; hasMore?: boolean; nextCursor?: string | null }>
// 另有一个用 `after` 代替 `cursor` 的废弃 overload，和 listEvents 相同
```

把 `nextCursor` 作为 `cursor` 传回去就是手动翻页；不是手动翻页就用 `listAllEvents`。
:::

`listAllEvents` 跟着服务端的 `next_cursor` 一直走到 `has_more` 为 false，对没有游标分页的服务端回落到走 `after`：

```ts
const all = await client.listAllEvents(agentId, sessionId)
```

```ts
listAllEvents(
  agentId: string,
  sessionId: string,
  opts?: { cursor?: string; types?: string[]; pageSize?: number },
): Promise<SessionEvent[]>
/** @deprecated */
listAllEvents(
  agentId: string,
  sessionId: string,
  opts: { after?: number; types?: string[]; pageSize?: number },
): Promise<SessionEvent[]>
```

| 参数 | 类型 | 说明 |
|---|---|---|
| `opts.cursor` | `string` | 从这个位置之后开始读——保存的 `nextCursor` 或流式事件的 `cursor`。从 cursor 开始的读取不会回落到 `after`。 |
| `opts.after` | `number` | 废弃的 overload。强制走 engine-only 通道，并从这个通道的位置开始翻；统一历史的 `seq` 不是这种位置。同时传 `cursor` 和 `after` 会在发请求前抛 `TypeError`。 |
| `opts.types` | `string[]` | 和 `listEvents` 一样的服务端过滤，对每一页都生效。 |
| `opts.pageSize` | `number` | 每次请求用的 `limit`。默认 500，也被夹到 500。 |

事件按 `seq` 升序返回。有几道手写循环通常没有的保险：两条通道在游标推不动时都会停下（且不会把重复页
再拼进结果），所以一个行为异常的服务端只多花你一次请求，而不是把你卡在死循环里；回落通道上，小于等于
游标的事件会被丢掉，所以页边界上被重放的那条事件不会两次到你手里。

---

### `streamEvents(agentId, sessionId, opts?)`

```ts
streamEvents(
  agentId: string,
  sessionId: string,
  opts?: { cursor?: string; signal?: AbortSignal },
): AsyncGenerator<SessionEvent>
/** @deprecated */
streamEvents(
  agentId: string,
  sessionId: string,
  opts: { after?: number; signal?: AbortSignal },
): AsyncGenerator<SessionEvent>
```

| 参数 | 类型 | 说明 |
|---|---|---|
| `opts.cursor` | `string` | 续传令牌——某个之前事件的 `cursor`。服务端从它之后开始重放。 |
| `opts.after` | `number` | 废弃的 overload。续传 engine-only 通道，编号和统一历史的 `seq` 不同。只用于旧的 engine-only 通道位置。 |
| `opts.signal` | `AbortSignal` | 中止底层请求。当 signal 已经处于 aborted 状态时，生成器会安静返回，而不是抛错。 |

一个产出 `SessionEvent` 的异步生成器。已有 Session 要传入保存的 cursor，只有新 Session 的第一轮才能省略。不带 cursor 会从开头重放旧答复和 `run.finished`。见[两轮对话示例](../build/events.md#streaming-a-turn)和[丢失 cursor 后的恢复限制](../build/events.md#existing-session-without-a-saved-cursor)。

```ts
import { assistantText, isRunFinished, runOutcome } from '@zoowork-ai/sdk'

async function readReply(savedCursor?: string) {
  const ctl = new AbortController()
  const timeout = setTimeout(() => ctl.abort(), 120_000)
  let text = ''
  let cursor = savedCursor
  try {
    for await (const ev of client.streamEvents(agentId, sessionId, { cursor, signal: ctl.signal })) {
      text += assistantText(ev)
      cursor = ev.cursor ?? cursor // Persist after processing with the Session ID.
      if (isRunFinished(ev)) return { text, cursor, outcome: runOutcome(ev) }
    }
    throw new Error('Read ended before run.finished')
  } finally {
    clearTimeout(timeout)
    ctl.abort()
  }
}
```

四条值得知道的行为：

- **这个流的作用域是 session，回合结束时它不会关闭。** 你要自己用 `isRunFinished` 跳出来，
  并且在离开循环时永远记得 abort 掉 controller。
- **服务端会在空闲时关闭这个流。** 用
  `streamEvents(agentId, sessionId, { cursor: lastCursor })` 重连，`lastCursor` 从每个事件的
  `cursor` 里记下来。续传是服务端做的，所以两个窗口之间的内容不会丢。SDK 不会替你重连。
- **`chat.delta` 预览帧会被跳过。** 它们以 SSE `event_delta` 帧的形式，走另一条非持久的通道，
  语义是快照替换，SDK 会把它们丢掉。你看到的永远只有持久事件。
- **边界事件会去重。** 每一帧的持久 `seq` 取自 JSON body，取不到时才回退到 SSE 的 `id:` 行；
  生成器会丢弃那些 `seq` 非负、且不大于它上一次产出值的事件，所以重连时被重放的边界事件不会
  两次到达你手里。归一化后 `seq` 为 `-1` 的帧不带可用游标，会被放行而不是丢弃。

非 2xx 建连响应由普通 HTTP 共用的解析器转成 ZooworkError，可能带 type、requestId 和其他取证字段。非 JSON 响应仍可能没有 type；保留 status 兜底。

## 其他契约细节

- `user.message` 和 `initial_events` 可带 `actor: { ref }`；ref 为 1–200 个 `[A-Za-z0-9._:@+-]` 字符，由已鉴权后端选择。省略回退 owner，actor 内 token/未知字段拒绝，IM session 拒绝调用方 actor。归属标识不是权限或文件隔离。
- 间隔定时任务写 `{ kind: 'every', everyMs: 60_000 }`，可选 epoch 毫秒 `anchorMs`。旧 `every` 字段需明确迁移，不猜单位。运行记录可带 `session_id`，缺失时不能推断关联。
- `SkillVersionRecord` 是 `{ skill_id, version, state }`，不是根记录。创建重复 name 为 409；版本按内容去重；HTTP key 并非所有上传的幂等保证。
- `run_status` 可为 null，`pending_approvals` 是数字。审批时间使用 `requested_at`；可选 preview 是字符串，另有 `allowed_decisions`、timeout 和 resolution 字段。202/signaled 表示决定已提交，最终状态应从审批记录读取。
- Platform key 不能管理自定义 Environment；使用默认 sandbox。见 [Environments](../build/environments.md)。
- MCP 声明可通过 `context.meta` / `context.headers` 显式传运行时 context，并通过 server 级 `permission` 和按原始工具名精确匹配的 `tools` 设置审批行为。tool policy pattern 支持精确名称、全局 `*` 或一个末尾 `prefix*`；`alsoAllow` 仍只支持精确名称。
- 钉钉直接绑定使用 `platform: 'dingtalk-connector'` 和 `clientId` / `clientSecret`。飞书请求接受 `permission_admin_enabled`，渠道响应可返回文档 capability 的同步、provider、缺失 scope 和管理员审批状态。

## 类型

大多数响应类型的末尾都有 `[k: string]: unknown`。这套 API 处于 Developer Preview 阶段，
可能在同一个版本内新增字段：对你不认识的东西选择忽略，而不是报错。

没有这个索引签名的那几个是**故意封闭的** ——`SessionEvent`、`SessionHistoryEntry`、`ToolCall`、
`ExecResult`、`WakeResult`、`Ownership`、`EnvironmentConfig`、`AgentResource`、`OutcomeConfig`、
`OutcomeEvaluator`、`SystemPromptDeclaration`、`SSEMessage`、`ZooworkConfig`、`ZooworkAuth`、
`McpContextConfig`、`McpToolPermissionOverride`、`AddChannelInput`、`UpdateChannelInput` 和
`ChannelSetupInput` 不接收多余字段，额外字段会产生编译错误。

这里的小节只覆盖本页示例涉及的类型。Skill registry、审批、定时任务、wake、exec 和 Environment
相关类型都在[完整导出清单](#完整导出清单)中，字段细节也写在 JSDoc 里，编辑器悬停即可查看。
`ScheduleRecord` 和 `ScheduleUpdate` 分别描述定时任务的读取与写入形状。

### `SessionEvent`

```ts
interface SessionEvent {
  cursor?: string
  id?: string
  processedAt?: string | null
  seq: number
  eventType: SessionEventType | string
  payload: Record<string, unknown>
  runId?: string
  turn?: number
  createdAt?: string
}
```

| 字段 | 说明 |
|---|---|
| `seq` | 用于给事件排序的持久序号，不是续传位置。废弃的 `after` 通道编号不同，不要把 `seq` 传给 `after`。缺少可用序号时为 -1。 |
| `cursor` | 不透明的续传令牌，只有 `streamEvents` 产出的事件才带。以 `{ cursor }` 或查询参数原样发送，不转成数字。列表从当页的 `nextCursor` 继续。 |
| `eventType` | `SESSION_EVENT_TYPES` 里的一个，或者是原样保留的未知字符串。wire object 缺少类型时为 `''`。 |
| `payload` | 事件体。形状随类型而变；优先使用下面的辅助函数读取。 |
| `runId` | 这个事件属于哪个 run。 |
| `turn` | session 内的回合序号。 |
| `createdAt` | ISO 时间戳。 |

`SessionEvent` 使用 camelCase，`SessionRecord` 和 `AgentRecord` 使用 snake_case。统一通道的 REST 和 SSE
wire object 使用 snake_case，旧 SSE 通道也可能使用 camelCase。`normalizeEvent()` 会统一两种格式，因此
SDK 读取结果始终使用 `eventType`。见[事件](../build/events.md)。

### `AgentRecord`

```ts
interface AgentRecord {
  agent_id: string
  computer_id?: string
  config_version?: number
  declared?: Record<string, unknown>
  resolved_skills?: { skill_id: string; name?: string; version?: number | string; eligible?: boolean }[]
  resolved_environment?: {
    environment_id?: string
    version?: number
    provider?: string
    template_ref?: string
    build_id?: string
    networking?: { type?: 'unrestricted' | 'limited' | string; allowed_hosts?: string[] }
    [k: string]: unknown
  }
  environment_locked?: boolean
  environment_locked_at?: string | null
  status?: AgentStatus
  ownership?: Ownership
  sandbox_resource_class?: string
  [k: string]: unknown
}
```

这份记录上值得先读一眼的是 `environment_locked`。第一次创建沙箱时它翻成 `true`，从那之后，
每一次改这个 agent 的 Environment 都是 `409 environment_locked`——停掉 agent 也清不掉它。
第一个沙箱还在创建时，修改 Environment 会返回 `409 agent_lifecycle_operation_in_progress`；
等这次创建结束后再重试。`environment_locked_at` 是它翻转的时刻。`resolved_environment` 是这个 agent 实际 pin 上的那个
Environment 版本；当 Environment 没声明网络时，它的 `networking` 默认是 `{ type: 'unrestricted' }`。

一个接口，两种响应形状：

| | 创建回执（`createAgent`） | 读取投影（`getAgent`、`updateAgent`） |
|---|---|---|
| 版本号 | `config_version`（顶层） | `status.config_version` |
| 名称 | 没有 | `declared.name` |
| 生命周期状态 | 没有 | `status.desired_state` |
| `declared` | 无 | 有 |
| `status` | 无 | 有 |

`config_version` 被标成可选，正是因为这个。读它的时候写成
`agent.status?.config_version ?? agent.config_version`。

### `AgentStatus`

```ts
interface AgentStatus {
  desired_state?: 'running' | 'stopped' | 'deleted' | string
  agent_desired_state?: 'running' | 'stopped' | 'deleted' | string
  computer_desired_state?: 'running' | 'stopped' | 'deleted' | string
  actual_state?: 'activating' | 'active' | 'degraded' | 'error' | 'stopped' | 'deleting' | string
  config_version?: number
  render_state?: string
  status_message?: string | null
  channels?: { expected?: number; connected?: number; degraded_since?: string | null }
  [k: string]: unknown
}
```

::: info 通过 `desired_state` 判断 API 就绪状态
`desired_state` 决定 API 能否使用：`running` 是 `createSession()` 和 `postEvents()`
的前置条件，其他状态会返回 `409 agent_not_running`。

只有 `agent_desired_state`（Agent 自身的运行状态）和 `computer_desired_state`（承载它的
Computer）都是 `running` 时，`desired_state` 才是 `running`。

`actual_state` 由 `desired_state` 推导而来，不是观测到的就绪状态：运行时为 `active`，停止时为
`stopped`，删除过程中为 `deleting`。它不反映渠道健康。`running` 不在它的枚举中，因此应轮询
`status.desired_state`。见 [Agents](../build/agents.md#agent-生命周期)。
:::

`channels` 是兼容字段：`expected` 和 `connected` 始终为 `0`，`degraded_since` 始终为 `null`。

这里的 `config_version` 是读取路径上的权威版本号。

### `AgentResource`

```ts
interface AgentResource {
  name: string
  userTimezone?: string
  model?: { primary: string; input?: string[]; max_tokens?: number; thinking?: ThinkingLevel | null }
  persona?: { docs: { name: string; content: string; seed_policy?: string }[] }
  skills?: { skill_id: string; name?: string; version?: number | 'latest' }[]
  include_global_skills?: boolean
  labels?: Record<string, string>
  tool_policy?: Record<string, unknown>
  mcp?: McpServerDeclaration[]
  custom_tools?: CustomToolDeclaration[]
  system_prompt?: SystemPromptDeclaration
  outcome?: OutcomeConfig | null
  sandbox?: { scope: 'agent' | 'session' }
  environment_id?: string
  environment_version?: number
}
```

你发给 `createAgent()` 的配置。`name` 是唯一必填的字段。`mcp` 声明远程 MCP server。
`custom_tools` 声明由你的应用执行、run 在中途等待结果的工作。
`system_prompt` pin 一个模板版本（创建时省略等于「当前 active 的平台版本」，
从此定住；PUT 时和 `tool_policy` 一样整体替换），`outcome` 是无人值守 cron 触发的 agent 级
默认门。

`userTimezone` 是 prompt context 和消息时间戳使用的 IANA timezone 名称，不设置 Schedule timezone。`include_global_skills` 默认 `true`；设为 `false` 会关闭自动挂载的 global Skills，但不会删除显式安装的 Skills。传入空的 `skills` array 也会关闭自动挂载。每个 `skills` 条目停留在创建时解析出的版本；有条目带 `name` 时，这个列表成为 Agent 的精确 Skill 集合，见[创建时选择 Skills](../build/skills.md#choose-skills-at-creation)。

省略 `model` 会把创建时生效的平台默认值写入 Agent。默认值可能变化；需要确定性部署时，请调用 `listModels()` 并明确设置 `primary`。

**`AgentResource` 是封闭的。** 它没有索引签名，所以多写一个键是 TypeScript 错误，
而不是一个能发到服务端的字段。更新的服务端所接受的新字段，只能走
`updateAgent(agentId, sections)`——那个参数的类型是 `Record<string, unknown>`，什么都不检查。

创建时的 `skills` 会生效但不被任何读取面回显——确认安装用 `listAgentSkills()`，不要看创建回执。
逐字段的说明见 [Agents](../build/agents.md)。

### `ThinkingLevel`、`AgentModelUpdate` 与 `AgentUpdate`

```ts
type ThinkingLevel = 'off' | 'low' | 'medium' | 'high' | 'max'
type AgentModelUpdate = Partial<NonNullable<AgentResource['model']>>
type AgentUpdate = { model?: AgentModelUpdate; [section: string]: unknown }

const change = { model: { thinking: 'high' } } satisfies AgentUpdate
const clear = { model: { thinking: null } } satisfies AgentUpdate
await client.updateAgent(agentId, change)
await client.updateAgent(agentId, clear)
```

`updateAgent()` 仍然接收 `Record<string, unknown>`。可以用类型注解或 `satisfies AgentUpdate`
主动检查字段，包括不带 `primary` 的 `model` 部分更新。`null` 清除 Agent 已声明的 thinking
档位，省略则保留原值。响应类型中的 `ModelInfo.thinking` 是可选字段。
`SchedulePayload.thinking` 使用 `ThinkingLevel | null`，只作用于 `agentTurn`；清除后
Schedule 重新跟随 Agent。见 [Agent thinking](../build/agents.md#设置-thinking-档位)和
[Schedule 覆盖](../build/schedules.md#override-the-thinking-level)。

### `McpServerDeclaration`

```ts
interface McpServerDeclaration {
  name: string
  url: string
  transport?: 'streamable-http' | 'sse'
  credential?: string
  auth?: { type: 'vault' } // beta
  toolFilter?: string[]
  exposure?: 'deferred' | 'direct'
  context?: { meta?: boolean; headers?: boolean }
  permission?: 'always_ask' | 'always_allow'
  tools?: Record<string, { permission: 'always_ask' | 'always_allow' }>
  [k: string]: unknown
}
```

省略 `exposure` 默认走 `deferred`：工具先留在 `tool_search` / `tool_describe` 后面，加载后才可用。`direct` 会在首个模型请求就声明工具。没有 `auto` 这个值，已加载的延迟工具会在同一个 Session 的后续回合继续可用。公共 API key 无法写入 `credential`。需要 credential 的 Server 声明 `auth: { type: 'vault' }`，从每次创建 Session 时挂载的 Vault 获取 credential（beta）：可以是每个用户自己的 Vault，也可以是所有 Session 共用的一个 Vault。否则该 Server 必须接受免鉴权请求。见 [MCP Server](../build/mcp.md) 和 [Vault](../build/vault.md)。

两个 context 开关都默认是 `false`。`meta` 在工具执行时添加 `_meta["ai.zooclaw/context"]`，`headers` 添加 `x-zooclaw-*` header；目录发现阶段两者都不带。context 包含 agent/session/computer 标识和可选 run/turn/config/actor 字段。它是上下文，不是鉴权凭据。

`permission` 是 Server 默认值。`tools` 按 MCP 原始工具名精确覆盖，不接受通配符，最多 64 条。省略时使用默认 allow 行为。优先级和审批处理见[权限策略](../build/permissions.md)。

### `AgentChannel`

```ts
interface AgentChannel {
  platform: string
  account: string
  display_name?: string | null
  dm_policy?: string
  group_policy?: string
  enabled?: boolean
  health?: string
  status?: string
  status_code?: string | null
  capabilities?: {
    feishu_documents?: {
      permission_admin_enabled: boolean
      sync: { state: 'pending' | 'applied' | 'retry' | 'error' }
      provider: {
        state: 'ready' | 'degraded'
        missing_scopes: string[]
        approval_state?: 'pending_admin' | null
      }
    } | null
  } | null
  [k: string]: unknown
}
```

在添加、更新或扫码配置时打开 `permission_admin_enabled` 只是发出请求。应读取这份 capability 投影，判断 scope 同步是已生效、degraded、正在重试，还是等待管理员审批。

### `AgentSkill`

```ts
interface AgentSkill {
  skill_id?: string
  name?: string
  version?: number | string
  scope?: 'global' | 'org' | 'personal' | 'pack' | string
  eligible?: boolean
  files?: { path: string; size?: number; sha256?: string }[]
  [k: string]: unknown
}
```

`scope` 描述可见范围，不等于 registry 内容编辑权限。Platform key 可以把已有可见的 global、组织、Project 和 personal Skill 赋给自己的 Agent，Registry 写操作需要符合前述 key 写权限和部署要求。保留未知 scope 值；见 [Skills](../build/skills.md)。

### `SessionRecord`

```ts
interface SessionRecord {
  session_id: string
  session_key?: string
  channel?: string
  run_status?: string | null
  pending_approvals?: number
  status?: string | null
  metadata?: Record<string, unknown>
  archived?: boolean
  deleted?: boolean
  skill_config_version?: number
  isolation?: 'shared' | 'session' | string
  project_id?: string | null   // createSession receipt with Vault fields (beta)
  vault_ids?: string[]         // createSession receipt with Vault fields (beta)
  vault_binding?: VaultBinding // createSession receipt with Vault fields (beta)
  queue?: {
    selected_mode: 'steer' | 'followup' | 'collect' | 'interrupt' | string | null
    default_mode: 'steer' | 'followup' | 'collect' | 'interrupt' | string
    effective_mode: 'steer' | 'followup' | 'collect' | 'interrupt' | string
    selection_version: number
    writable: boolean
    unavailable_reason: string | null
    effective_boundary: 'next_turn_config_load' | string
  }
  updated_at?: string
  history?: SessionHistoryEntry[]
  [k: string]: unknown
}
```

只有读取时带了 `history: true`，`history` 才会出现；它装的是最近的 `limit` 行，按 `seq` 升序排列。

不同响应路径上的字段并不相同：`createSession()` 返回 `status: "running"`，不返回 `run_status`；
`getSession()` 返回 `status: null`，同时返回 `run_status`；`listSessions()` 的每一行包含
`run_status`，不包含 `status`。旧的 `status` 字段不是 run 的结果，不同部署上的值可能不同。
最近一次 run 的状态应读取 `run_status`；没有最近 run 时可为 null。`pending_approvals` 是数量，不是数组。
`isolation` 在创建时记录，之后不会改变：不带 Vault 字段时省略为 `shared`，共享 Agent 的 `/workspace`；`session` 则让 Session 拥有自己的 workspace。创建回执、`getSession()` 和两种列表方式都带这个字段；如果 Session 从某个已记录的配置版本获取 Skills，还会带
`skill_config_version`。`queue` 只出现在 `getSession()` 上：`selected_mode` 有值时 `effective_mode`
取它，否则取 Agent 配置中的 `default_mode`。这些都是响应字段，见[读取 Session](../build/session-operations.md#read-a-session)。
`deleted` 出现在 `listSessionPage()` 用 `includeDeleted: true` 返回的 deletion tombstone 上；tombstone 不是可读取的 Session resource。
`session_key` 带频道前缀：你通过 API 创建的 session 是 `api:<session_id>`。`channel` 在你自己创建的
session 上是 `api`，在定时任务触发出来的 session 上是 `cron`。

### `SessionListPageOptions` 与 `SessionListPage`

```ts
interface SessionListPageOptions {
  cursor?: string
  limit?: number
  excludeChannels?: string[]
  includeSurfaces?: string[]
  runtimeModes?: Array<'active' | 'preview' | 'authoring' | 'evaluation'>
  includeArchived?: boolean
  includeDeleted?: boolean
}

interface SessionListPage {
  sessions: SessionRecord[]
  next_cursor: string | null
  includes_deleted?: true
}
```

`includeDeleted` 会加入已删除 Session 的 tombstone，并改变 cursor scope。用 cursor 续传时，必须保持它和其他 filter 不变。请求该模式后，响应会用 `includes_deleted: true` 确认。

### `SessionHistoryEntry`

```ts
interface SessionHistoryEntry {
  seq: number
  entry_type: string
  entry: Record<string, unknown>
  created_at?: string
}
```

一行会话记录。这是**落盘的会话记录，不是事件日志** ：当 `entry_type: 'message'` 时，
对话文本以 `{ role, content }` 的形式放在 `entry.message` 下。`entry_type` 还有别的取值
（session 锚点、压缩标记、模型变更）；过滤出 `message`，其余跳过。

用它来找回那些你漏掉了事件的回答；想要事件流的时候用 `listEvents`。

### `OutboundEvent`

```ts
interface OutboundEvent {
  type: string
  content?: unknown
  actor?: { ref: string; token?: never }
  [k: string]: unknown
}
```

一个写入侧的事件。`type` 是 `user.message`、`user.interrupt`、`user.tool_confirmation`、
`user.custom_tool_result`、`system.message` 之一。索引签名承载按类型不同的字段：`user.message` 用 `content`，
`system.message` 用 `text`。

`type` 的类型是 `string`，所以打错字也能编译过。服务端会拒绝它。

### `ModelInfo`

```ts
interface ModelInfo {
  model: string
  display_name?: string
  family?: string
  api?: string
  expired_at?: string | null
  expired_fallback_to?: string | null
  retired_at?: string | null
  revision?: number
  lifecycle_status?: 'active' | 'scheduled' | 'draining' | 'retired' | string
  selectable?: boolean
  retire_not_before?: string | null
  default_for?: string[]
  thinking?: { default: ThinkingLevel; levels: ThinkingLevel[] }
  [k: string]: unknown
}
```

`model` 是稳定的别名，作为 `resource.model.primary` 提交。`family` 是展示用的元数据；`api`
是协议面（`anthropic-messages`、`openai-completions` 或 `openai-responses`）。`selectable: false` 表示不能在新 Agent 或新配置里选择这个 alias，即使该 row 仍然保留给已有引用。lifecycle timestamp、status、replacement alias、revision 和 default category 描述这个过渡过程。请保留未来出现的未知值。

### `Ownership`

```ts
interface Ownership {
  owner_uid: string
  org_id: string
  project_id?: string | null
  visibility?: 'private' | 'project'
}
```

Ownership 标识资源所属的 owner 和组织，不会授予访问权限。`createAgent()` 不要传这个字段。
需要使用时，从 `created.ownership` 读取实际值。

TypeScript `createEnvironment()` 签名要求传入 `ownership`，但这个签名不意味着 Platform key 可以管理 Environment：根 `/environments` 路由返回 404。使用托管的默认 sandbox；见 [Environments](../build/environments.md)。

### `ToolCall`

```ts
interface ToolCall {
  phase: 'start' | 'end' | 'blocked'
  toolName: string
  toolCallId: string
  args?: Record<string, unknown>
  isError?: boolean
  resultPreview?: string
}
```

`agent.tool` 事件解码后的形态，由 `toolCall()` 返回。

一次工具调用会产生**一串共享同一个 `toolCallId` 的事件，每个 phase 一个** ：`start` 带 `args`，
`end` 带 `isError` 和 `resultPreview`。`blocked` 表示调用未执行即结束，是终态，后面不会再有 `end`。原因包括策略拒绝、审批拒绝、超时或取消，或被 interrupt 打断；具体读取原始事件 payload 的 `deniedReason`。等待审批应读取 `agent.approval` 的 `requested`。
按 `toolCallId` 配对——并发调用时，它们在流里**不相邻** 。一个工具失败不会让 run 失败：
`isError: true` 不保证最后的 run 会 `succeeded`。模型可能恢复后成功，也可能失败；应检查最终 run status 和 termination。见[事件](../build/events.md)。

### 配置类型

`ZooworkConfig`、`ZooworkAuth` 和 `ZooworkClient` 在
[`createZooworkClient`](#createzooworkclient-config) 一节里讲过。`ZooworkClient` 以类型的形式导出，
这样你可以把客户端传进自己的辅助函数：

```ts
import type { ZooworkClient } from '@zoowork-ai/sdk'

async function reply(client: ZooworkClient, agentId: string, text: string) { /* ... */ }
```

### `ZooworkError`

```ts
class ZooworkError extends Error {
  status: number
  type?: string
  code?: string // 0.15.0+
  contentType?: string
  bodySnippet?: string
  cfRay?: string
  requestId?: string
  retryable: boolean
}
```

所有方法在遇到非 2xx 响应时都会抛出它。匹配 `error.type`，永远不要匹配报错文本。
`code` 是错误 body 的顶层 `code`。body 同时有 `error.type` 时（例如 Session 路由上的 Vault binding 错误），`type` 保存 `error.type`，`code` 保存带点的 code。完整说明见[错误处理](./errors.md)。

## 事件辅助函数

作用在 `SessionEvent` 上的纯函数。它们都不碰网络。

| 辅助函数 | 签名 | 返回 |
|---|---|---|
| `isRunFinished` | `(e: SessionEvent) => boolean` | 对 `run.finished` 返回 `true`。 |
| `runOutcome` | `(e: SessionEvent) => 'succeeded' \| 'failed' \| 'aborted' \| undefined` | 这个 run 的结果；其他事件返回 `undefined`。 |
| `assistantText` | `(e: SessionEvent) => string` | `agent.assistant` 的助手文本；其他类型一律 `''`。 |
| `thinkingText` | `(e: SessionEvent) => string` | `agent.thinking` 的推理文本；其他类型一律 `''`。 |
| `toolCall` | `(e: SessionEvent) => ToolCall \| undefined` | `agent.tool` 解码后的工具活动；其他情况是 `undefined`。 |
| `messageText` | `(message: unknown) => string` | 一条 `{ role, content }` 消息的文本。 |
| `normalizeEvent` | `(raw: unknown, sseId?: string) => SessionEvent` | 把两种线格式中的任意一种吸收成 `SessionEvent`。 |

因为文本类辅助函数对不匹配的类型返回 `''`，你可以无条件地累加。见[事件](../build/events.md)。

### `messageText(message)`

助手文本在 `payload.message.content[]` 里，而 `content` 通常是一个 block 数组，其中**只有
`{ type: 'text', text }` 这种 block 带文本**——thinking 和工具调用的 block 不带，
而且一条消息可能装着好几个文本 block。它也接受一个普通字符串，写入侧的 `user.message`
content 回来时就是这种形态。

`messageText` 两种都能处理，所以它既适合处理事件，也适合处理会话记录的行：

```ts
import { messageText } from '@zoowork-ai/sdk'

const s = await client.getSession(agentId, sessionId, { history: true })
for (const row of s.history ?? []) {
  if (row.entry_type === 'message') console.log(messageText(row.entry.message))
}
```

`assistantText(e)` 就是加了事件类型判断的 `messageText(e.payload.message)`。

### `normalizeEvent(raw, sseId?)`

```ts
function normalizeEvent(raw: unknown, sseId?: string): SessionEvent
```

两种线格式都接受，且永远不抛错。`sseId` 是 SSE 的 `id:` 行；只有数字旧 ID 才能为缺失的 seq 兜底，不透明 ID 用于 cursor。
`listEvents` 和 `streamEvents` 已经调用这个函数。只有直接解析原始事件时才需要单独调用。

未知的事件类型会原样放过，而不是抛错，因为 API 可能在同一个版本内新增类型。

### `SESSION_EVENT_TYPES`

```ts
const SESSION_EVENT_TYPES: readonly [
  'run.started', 'run.finished',
  'chat.delta', 'chat.final', 'chat.aborted', 'chat.error',
  'agent.lifecycle', 'agent.assistant', 'agent.thinking', 'agent.tool', 'agent.item',
  'agent.plan', 'agent.approval', 'agent.custom_tool_use', 'agent.command_output', 'agent.patch',
  'agent.compaction', 'agent.error',
  'attachment.created', 'message.outbound',
]

type SessionEventType = (typeof SESSION_EVENT_TYPES)[number]
```

读取侧的完整词表：20 种类型。`SessionEvent.eventType` 的类型是 `SessionEventType | string`，
所以来自更新版本服务端的未知类型仍然能通过类型检查，也仍然会到达你手里。

用这个数组做校验，或者用来构造过滤条件：

```ts
import { SESSION_EVENT_TYPES, type SessionEventType } from '@zoowork-ai/sdk'

const known = new Set<string>(SESSION_EVENT_TYPES)
if (!known.has(ev.eventType)) console.warn('unknown event type', ev.eventType)
```

`run.finished` 是一个回合的结束，`payload.status` 取 `succeeded`、`failed` 或 `aborted`。
`chat.delta` 永远不会从 `streamEvents` 到达你——那些帧被跳过了。

## `parseSSE`

```ts
function parseSSE(body: ReadableStream<Uint8Array>): AsyncGenerator<SSEMessage>

interface SSEMessage {
  event: string
  id?: string
  data: unknown
}
```

原始的 SSE 行解析器，为进阶用途而导出。`streamEvents()` 内部已经在用它，常规工作里你不需要它。

它每一帧产出一个 `SSEMessage`：`event` 是 SSE 事件名（默认是 `message`），`id` 是 `id:` 行——
对统一通道来说它是不透明的续传 cursor，不等同于 `seq`——`data` 是 JSON 解析后的体，负载不是 JSON 时退回原始字符串。

当你自己调用流式端点时才用它，比如想看到 `streamEvents()` 刻意跳过的 `event_delta` 预览帧：

```ts
import { parseSSE, normalizeEvent } from '@zoowork-ai/sdk'

const res = await fetch(url, {
  headers: { Authorization: `Bearer ${apiKey}`, Accept: 'text/event-stream' },
})

for await (const msg of parseSSE(res.body!)) {
  if (msg.event === 'event_delta') continue
  console.log(normalizeEvent(msg.data, msg.id))
}
```

丢掉 `id:` 行会让你的续传游标卡死，这就是解析器把它暴露出来的原因。

## Webhook helpers

接收 helpers 验证和解析收到的 delivery，不是 webhook endpoint 管理方法。注册和 delivery 管理见 [Webhooks](../build/webhooks.md)。

| Helper | 行为 |
|---|---|
| `await verifyWebhookSignature(input)` | 验证 raw-body 签名和 timestamp，返回 `{eventId, timestamp}`。 |
| `await unwrapWebhook(input)` | 验签并解析 `WebhookEvent` envelope。 |
| `isKnownWebhookEventType(type)` | 根据 SDK 认识的 event name 收窄类型。 |
| `knownWebhookEvent(event)` | 返回带 known-type cast 的同一个 event，未知时返回 `undefined`，不验证每个 `data` 字段。 |
| `await signWebhook({eventId, timestamp, body, secret})` | 为离线 receiver test 构造 signature headers，不发送或发布 platform event。 |

验证 input 包含 `headers`、原始 `rawBody`（`Uint8Array` 或 string），以及可选的 `secret`、`now`、`toleranceSeconds`、`maxBodyBytes`。省略 `secret` 时读取 `ZOOWORK_WEBHOOK_SECRET`；显式 secret 可以是一个 string，也可以是用于轮换的 readonly array。`now` 使用**毫秒**，签名及返回的 timestamp 使用 Unix **秒**。默认 tolerance 为 300 秒，body limit 为 16 KiB。

验签前不要解析或重新序列化 JSON。`unwrapWebhook` 检查基础 envelope，同时保留未知 event type 和 data field；handler 仍需验证 event-specific data。它不检查 body `id` 是否等于 `webhook-id`。使用验签得到的 delivery ID 去重，并按应用要求检查两者相等。验证失败会抛 `ZooworkWebhookError`。SDK 的 event 常量是 parser 词表，不是 deployment 可用性保证。

## Vault（beta） {#vault-beta}

::: warning Beta
Vault 方法、`createSession` 的 `isolation`，以及下面的 helper 都需要 SDK 0.15.0 或更高版本。Vault 还需要 Platform API key。使用其他类型的 key 时，Vault 方法会以 `VaultBetaUnavailableError` reject（服务端 code 为 `404 service_api.not_found`），带 Vault 字段的 `createSession` 也会以它 reject（`400 vault.session_fields_unavailable`）。字段和行为在正式发布前可能变化。工作流见 [Vault](../build/vault.md)。
:::

`ZooworkClient` 包含这些方法（`VaultApi` interface）：

```ts
createVault(input: VaultCreateInput, opts: VaultWriteOptions): Promise<VaultRecord>
listVaults(opts?: VaultListOptions): Promise<VaultPage>
getVault(vaultId: string): Promise<VaultRecord>
updateVault(vaultId: string, input: VaultUpdateInput, opts: VaultRevisionWriteOptions): Promise<VaultRecord>
archiveVault(vaultId: string, opts: VaultRevisionWriteOptions): Promise<VaultRecord>
deleteVault(vaultId: string, opts: VaultRevisionWriteOptions): Promise<void>

createVaultCredential(vaultId: string, input: VaultCredentialCreateInput, opts: VaultWriteOptions): Promise<VaultCredentialRecord>
listVaultCredentials(vaultId: string, opts?: VaultCredentialListOptions): Promise<VaultCredentialPage>
getVaultCredential(vaultId: string, credentialId: string): Promise<VaultCredentialRecord>
updateVaultCredential(vaultId: string, credentialId: string, input: VaultCredentialUpdateInput, opts: VaultRevisionWriteOptions): Promise<VaultCredentialRecord>
archiveVaultCredential(vaultId: string, credentialId: string, opts: VaultRevisionWriteOptions): Promise<VaultCredentialRecord>
deleteVaultCredential(vaultId: string, credentialId: string, opts: VaultRevisionWriteOptions): Promise<void>
validateVaultCredential(vaultId: string, credentialId: string): Promise<VaultCredentialValidation>

revokeSessionVaultBinding(agentId: string, sessionId: string, opts: VaultRevisionWriteOptions): Promise<VaultBinding>
createVaultOffboarding(input: VaultOffboardingInput, opts: VaultWriteOptions): Promise<VaultOffboarding>
getVaultOffboarding(offboardingId: string): Promise<VaultOffboarding>
```

`VaultWriteOptions` 是 `{ idempotencyKey: string }`，作为 `Idempotency-Key` 发送。`VaultRevisionWriteOptions` 再加 `revision: number`，作为 `If-Match` 发送。`validateVaultCredential` 两者都不发送。这些 option 对象只携带这两个 header；SDK 不提供在 Vault 调用上设置其他 header 的方式。这些方法从不重试。

| 方法 | 说明 |
|---|---|
| `createVault` | `201`。`input` 是 `{ scope: 'org', name, metadata? }` 或 `{ scope: 'project', project_id, name, metadata? }`。具名 Project 的 key 为自己的 `proj_…` ID 创建 project Vault；Default Project 的 key 创建 org Vault。 |
| `listVaults` | key 的 scope 内的 Vault。选项：`cursor`、`limit`（1–100）、`status`（`active` 或 `archived`）、`scope`。 |
| `updateVault` | 修改 `name`、`metadata` 或两者。保持不变的字段省略即可；不要发送 `null`。 |
| `archiveVault` / `archiveVaultCredential` | 停止新的使用。正在使用它的 Session 会在下一次 MCP 调用时被拒绝。不可撤销。 |
| `deleteVault` / `deleteVaultCredential` | `204`，重试时仍返回 `204`。之后读取返回 `404 vault.not_found`。 |
| `createVaultCredential` | `201`。`auth` 是 `static_bearer`、`static_headers` 之一，或 `refresh_owner: 'external'` 或 `'engine'`（带 `refresh`）的 `mcp_oauth`。 |
| `updateVaultCredential` | 重命名、轮换 secret，或两者兼有。`auth` 是 `{ headers }` 或 `{ access_token, expires_at?, refresh_owner?, refresh? }`；轮换 `mcp_oauth` token 时要发送 `expires_at`。 |
| `getVaultCredential` | 包含 `health`；用 `vaultCredentialHealthState` 读取。 |
| `validateVaultCredential` | 探测 MCP Server；不保存任何内容。 |
| `revokeSessionVaultBinding` | `revision` 是 `createSession` 返回的 `vault_binding.revision`。它的 `404 service_api.not_found` 也可能表示 Agent 或 Session 不存在，所以它以普通 `ZooworkError` reject，而不是 `VaultBetaUnavailableError`。 |
| `createVaultOffboarding` | `202`。在后台 revoke 列出的 1–100 个 Session。轮询 `getVaultOffboarding`，直到 `status` 不再是 `in_progress`；处于 `not_found` 的 Session 没有被 revoke。 |

### 带 Vault 字段的 `createSession` {#createsession-with-vault-fields}

```ts
createSession(agentId: string, input: SessionCreateInput & SessionVaultFields, idempotencyKey: string): Promise<SessionRecord>
```

`SessionVaultFields` 是：

```ts
interface SessionVaultFields {
  isolation: 'shared' | 'session'
  vault_ids: [string, ...string[]]
  credential_bindings?: { server_name: string; credential_id: string }[]
  external_user_ref?: string
  vault_binding_options?: { expires_at?: string | null; allow_delegate?: false; allow_unattended?: false }
}
```

带这些字段时，类型要求 `isolation` 和 idempotency key，但不保证请求会被接受。`SessionCreateInput` 允许 `idle_compaction` 和 `runtime_mode`，而服务端在 `vault_ids` 非空时会以 `400 invalid_request` 拒绝 `idle_compaction`、`config_version`、`skill_config_version` 以及 `'active'` 以外的 `runtime_mode`。不要把 Vault 字段传成 `null` 或 `[]`；任何一个 Vault 字段都会让请求成为 Vault 请求。回执包含 `project_id`、`vault_ids` 和 `vault_binding`（`VaultBinding`）。

### 记录类型 {#records}

```ts
interface VaultRecord {
  id: string
  scope: 'org' | 'project' | string
  project_id: string | null
  name: string
  metadata: Record<string, unknown>
  status: 'active' | 'archived' | 'deleted' | string
  revision: number
  purge_state: 'none' | 'pending' | 'failed' | 'complete' | string
  created_at: string
}

interface VaultCredentialRecord {
  id: string
  vault_id: string
  name: string
  purpose: 'mcp' | string
  auth_type: 'static_bearer' | 'static_headers' | 'mcp_oauth' | string
  mcp_server_url: string
  provider_account_ref: string
  refresh_owner: 'external' | 'engine' | string | null
  expires_at: string | null
  status: 'active' | 'archived' | 'deleted' | string
  revision: number
  secret_version: number
  purge_state: 'none' | 'pending' | 'failed' | 'complete' | string
  health?: { state: string; reason: string | null; retry_after: string | null } | null
}

interface VaultBinding {
  id: string
  root_binding_id: string
  parent_binding_id: string | null
  project_id: string | null
  source: 'session' | 'schedule' | string
  session_id: string | null
  schedule_id: string | null
  status: 'unrevoked' | 'revoked' | string
  revision: number
  expires_at: string | null
  credential_bindings: { server_name: string; vault_id: string; credential_id: string }[]
  profile: 'restricted' | 'session_isolated' | 'shared' | string
  external_user_ref: string | null
}
```

Record 从不携带 secret。每种 record 类型也接受未知字段。`VaultPage` 和 `VaultCredentialPage` 是 `{ data, next_cursor, has_more }`。`VaultCredentialValidation` 是 `{ status, stage, http_status, error_code, retryable, validated_at, request_id }`。`VaultOffboarding` 是 `{ id, status, external_user_ref, actor_ref, correlation_id, created_at, updated_at, completed_at, counts, sessions }`，`sessions` 的每一项都有 `agent_id`、`session_id`、`revision`、`state`、`attempts`、`last_code`、`next_attempt_at`、`vault_ids`、`revoked_revision` 和 `attempt_log`。

### 辅助函数与错误 {#helpers-and-errors}

| 导出 | 作用 |
|---|---|
| `VaultBetaUnavailableError` | `ZooworkError` 的子类，在客户端无法使用 Vault 时抛出。`type` 和 `code` 保留服务端 code；message 另带提示。 |
| `isVaultBetaUnavailable(error)` | 对 `VaultBetaUnavailableError` 返回 `true`，对 `code` 或 `type` 为 `vault.session_fields_unavailable` 的任何 `ZooworkError` 也返回 `true`。 |
| `vaultSessionErrorCode(error)` | 对由 Vault binding 引起的 Session 错误，返回 `'vault.binding_revoked'`、`'vault.binding_expired'` 或 `'vault.profile_restricted'`（两种写法都识别）；否则返回 `undefined`。 |
| `VAULT_SESSION_ERROR_CODES` | 把 runtime code（`vault_binding_revoked`，…）映射到带点的 code。 |
| `vaultCredentialHealthState(credential)` | credential 的 health 状态；SDK 不认识的状态返回 `unknown`，没有时返回 `null`。只有 `ok` 表示健康。 |

```ts
import { isVaultBetaUnavailable, vaultSessionErrorCode } from '@zoowork-ai/sdk'

try {
  await client.postEvents(agentId, sessionId, [{ type: 'user.message', content: 'Continue.' }])
} catch (error) {
  if (vaultSessionErrorCode(error) === 'vault.binding_revoked') {
    // The user's access was revoked: start a new Session only if they still have access.
  } else if (isVaultBetaUnavailable(error)) {
    // Vault is not enabled for this key or deployment.
  } else {
    throw error
  }
}
```

## 完整导出清单

```ts
import {
  createZooworkClient,
  DEFAULT_BASE_URL,
  ZooworkError,
  VaultBetaUnavailableError,
  isVaultBetaUnavailable,
  type SessionCreateInput,
  type ZooworkClient,
  type ZooworkConfig,
  type ZooworkAuth,
  type Ownership,
  type ModelInfo,
  type AgentResource,
  type ThinkingLevel,
  type AgentModelUpdate,
  type AgentUpdate,
  type AgentRecord,
  type AgentListParams,
  type AgentPage,
  type AgentPagePromise,
  type AgentStatus,
  type AgentSkill,
  type AgentChannel,
  type AgentChannelCapabilitySync,
  type AgentChannelCapabilities,
  type FeishuChannelProviderStatus,
  type FeishuDocumentsCapability,
  type ChannelPlatform,
  type AddChannelPlatform,
  type GuidedSetupPlatform,
  type AddChannelInput,
  type UpdateChannelInput,
  type ChannelSetupInput,
  type ChannelSetupSession,
  type ChannelPollResult,
  type FeishuSetupInput,
  type FeishuSetupSession,
  type FeishuPollResult,
  type McpContextConfig,
  type McpServerDeclaration,
  type McpToolPermission,
  type McpToolPermissionOverride,
  type CustomToolDeclaration,
  type CustomToolResultImageMimeType,
  type CustomToolResultContent,
  type CustomToolResultEvent,
  type SkillRecord,
  type SkillVersionRecord,
  type SessionRecord,
  type SessionListPageOptions,
  type SessionListPage,
  type SessionHistoryEntry,
  type SessionEvent,
  type SessionEventPage,
  type OutboundEvent,
  type PostEventReceipt,
  type ApprovalDecision,
  type ApprovalRecord,
  type CustomToolCallStatus,
  type CustomToolCallRecord,
  type ArtifactPage,
  type ArtifactRecord,
  type ArtifactStatus,
  type OutcomeConfig,
  type OutcomeEvaluator,
  type SystemPromptDeclaration,
  type SystemPromptInfo,
  type SystemPromptPreview,
  type SystemPromptPreviewInput,
  type SystemPromptUpgrade,
  type ScheduleSpec,
  type SchedulePayload,
  type ScheduleInput,
  type ScheduleUpdate,
  type ScheduleRecord,
  type ScheduleRun,
  type WakeResult,
  type ExecResult,
  type EnvironmentConfig,
  type EnvironmentResource,
  type EnvironmentRecord,
  type EnvironmentVersionRecord,
  SESSION_EVENT_TYPES,
  type SessionEventType,
  PUBLIC_INPUT_EVENT_TYPES,
  type PublicInputEventType,
  normalizeEvent,
  isRunFinished,
  runOutcome,
  messageText,
  assistantText,
  thinkingText,
  customToolUse,
  type CustomToolUse,
  toolCall,
  type ToolCall,
  parseSSE,
  type SSEMessage,
  WEBHOOK_EVENT_TYPES,
  WEBHOOK_SCHEDULE_CONFIG_EVENT_TYPES,
  type WebhookEventType,
  isKnownWebhookEventType,
  knownWebhookEvent,
  verifyWebhookSignature,
  unwrapWebhook,
  signWebhook,
  ZooworkWebhookError,
  type WebhookErrorCode,
  WEBHOOK_ID_HEADER,
  WEBHOOK_TIMESTAMP_HEADER,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_SECRET_ENV,
  WEBHOOK_TOLERANCE_SECONDS,
  WEBHOOK_DEFAULT_MAX_BODY_BYTES,
  type WebhookEvent,
  type WebhookEventFor,
  type KnownWebhookEvent,
  type WebhookEventData,
  type WebhookEventDataByType,
  type WebhookEventAttribution,
  type WebhookScheduleRunRef,
  type WebhookWaitingOnRef,
  type WebhookRunEventData,
  type WebhookRunStartedData,
  type WebhookRunFinishedData,
  type WebhookRunYieldedData,
  type WebhookApprovalEventData,
  type WebhookApprovalRequestedData,
  type WebhookApprovalResolvedData,
  type WebhookCustomToolEventData,
  type WebhookCustomToolRequestedData,
  type WebhookCustomToolResolvedData,
  type WebhookOutcomeEvaluatedData,
  type WebhookSessionCreatedData,
  type WebhookSessionArchivedData,
  type WebhookSessionDeletedData,
  type WebhookScheduleFireData,
  type WebhookScheduleDispatchedData,
  type WebhookScheduleDispatchFailedData,
  type WebhookScheduleSkippedData,
  type WebhookScheduleFinishedData,
  type WebhookScheduleConfigData,
  type WebhookTestData,
  type WebhookHeaders,
  type WebhookHeaderSource,
  type WebhookSignatureHeaders,
  type VerifyWebhookInput,
  type VerifiedWebhook,
  type SignWebhookInput,
  // Vault (beta), 0.15.0+
  VAULT_SESSION_ERROR_CODES,
  vaultSessionErrorCode,
  vaultCredentialHealthState,
  type VaultApi,
  type VaultSessionErrorCode,
  type VaultResourceStatus,
  type VaultPurgeState,
  type VaultScope,
  type VaultRecord,
  type VaultCreateInput,
  type VaultUpdateInput,
  type VaultPage,
  type VaultListOptions,
  type VaultCredentialListOptions,
  type VaultWriteOptions,
  type VaultRevisionWriteOptions,
  type VaultManagedRefreshInput,
  type VaultCredentialAuth,
  type VaultCredentialCreateInput,
  type VaultCredentialAuthRotation,
  type VaultCredentialUpdateInput,
  type VaultCredentialHealthState,
  type VaultCredentialHealth,
  type VaultCredentialRecord,
  type VaultCredentialPage,
  type VaultCredentialValidation,
  type VaultBindingCredential,
  type VaultBinding,
  type SessionIsolation,
  type SessionCredentialSelection,
  type SessionVaultBindingOptions,
  type SessionVaultFields,
  type VaultOffboardingSessionInput,
  type VaultOffboardingInput,
  type VaultOffboardingSessionState,
  type VaultOffboardingAttempt,
  type VaultOffboardingSession,
  type VaultOffboarding,
} from '@zoowork-ai/sdk'
```

`DEFAULT_BASE_URL` 就是那个会被 `ZOOWORK_BASE_URL` 和 `baseUrl` 选项覆盖掉的
公开网关 base；把它导出来，是为了让你能拿它做比较，或者自己拼 URL。

这就是全部公开接口。Session metadata 在调用 `createSession()` 时写入；
`PATCH /agents/{id}/sessions/{sid}` 返回 `405`。

## 分享与安装 Agent {#agent-sharing}

使用 Project API key。发布与安装的前置条件、安装方确认更新的流程见[分享与安装 Agent](../build/agent-sharing.md)。

| 方法 | 返回 | 用途 |
|---|---|---|
| `publishBuild(agentId, { revision_id, expected_shared_revision_id })` | `Promise<PublishedBuild>` | 发布已生效的 Build 修订。 |
| `createShareLink(agentId, idempotencyKey)` | `Promise<ShareLinkCreated>` | 创建分享链接，首次创建时返回 token。 |
| `listShareLinks(agentId)` | `Promise<ShareLink[]>` | 列出链接 ID 和撤销时间。 |
| `revokeShareLink(agentId, shareId)` | `Promise<void>` | 撤销指定链接。 |
| `previewInstall(token)` | `Promise<AgentInstallPreview>` | 安装前读取当前发布的源修订。 |
| `installSharedAgent(token, expectedSourceRevisionId, idempotencyKey)` | `Promise<InstalledAgent>` | 在安装方 Project 中安装只读副本。 |
| `listInstalledAgents(input?)` | `Promise<InstalledAgentPage>` | 分页列出副本，可筛选有可用更新的条目。 |
| `updateInstalledAgent(agentId, input, idempotencyKey)` | `Promise<InstalledAgentUpdateStatus>` | 将已确认的源修订应用到副本。 |
| `getUpdateStatus(agentId)` | `Promise<InstalledAgentUpdateStatus>` | 读取已安装 Agent 的更新状态。 |

## Agent Apps {#agent-apps}

在后端使用 Project API key 调用 `client.apps`，组织需要启用 Apps。观看角色、iframe 的源和会话有效期见[构建与嵌入 Agent Apps](../build/agent-apps.md)。

| 方法 | 返回 | 用途 |
|---|---|---|
| `apps.list(options?)` | `Promise<AppPage<AppRecord>>` | 分页列出 Project 中的应用。 |
| `apps.get(appId)` | `Promise<AppRecord>` | 读取应用状态与已上线版本。 |
| `apps.versions(appId, options?)` | `Promise<AppPage<AppVersion>>` | 分页列出应用版本。 |
| `apps.goLive(appId, version, idempotencyKey)` | `Promise<AppRecord>` | 将指定版本上线。 |
| `apps.previewSessions.create(appId, input, idempotencyKey)` | `Promise<AppSessionLink>` | 签发预览会话。 |
| `apps.viewerSessions.create(appId, input, idempotencyKey)` | `Promise<AppSessionLink>` | 为 viewer 或 contributor 签发嵌入链接。 |
| `apps.viewerSessions.revoke(appId, sessionId, idempotencyKey)` | `Promise<AppAcknowledgement>` | 撤销观看会话或预览会话。 |
| `apps.data.get(appId, collection, documentId)` | `Promise<AppDocument>` | 读取应用集合中的一份文档。 |

## 下一步

- [错误处理](./errors.md) —— 值得拿来分支的 `ZooworkError.type` 取值。
- [Agents](../build/agents.md) —— 创建、启动、修改，以及两种响应形状。
- [Sessions](../build/sessions.md) —— 驱动一个回合、给事件日志翻页、读取会话记录。

## Developer API 方法

SDK 中的数据库 viewer 方法在 production 当前不可用，因此不列入下面的可用方法。通过 Session 让 Agent 使用 `agent_db`；见 [Agent Database](../build/data-storage.md)。

```ts
  getUsage(opts?: UsageOptions): Promise<UsageResult>
  getBalance(): Promise<BalanceResult>
  getRunOutput(agentId: string, sessionId: string, runId: string, opts?: CursorOptions): Promise<RunOutput>
  getApproval(agentId: string, approvalId: string): Promise<ApprovalRecord>
  getCustomToolCall(agentId: string, callId: string): Promise<CustomToolCallRecord>
  listApprovalPage(agentId: string, opts?: ActionListOptions): Promise<ApprovalPage>
  listCustomToolCallPage(agentId: string, opts?: ActionListOptions): Promise<CustomToolCallPage>
  listAgentWebhooks(agentId: string, opts?: CursorOptions): Promise<AgentWebhookPage>
  createAgentWebhook(agentId: string, input: AgentWebhookInput, idempotencyKey: string): Promise<AgentWebhookCreated>
  getAgentWebhook(agentId: string, webhookId: string): Promise<AgentWebhookEndpoint>
  updateAgentWebhook(agentId: string, webhookId: string, input: Partial<AgentWebhookInput>): Promise<AgentWebhookEndpoint>
  deleteAgentWebhook(agentId: string, webhookId: string): Promise<void>
  rotateAgentWebhookSecret(agentId: string, webhookId: string, input: { revoke_previous_after: 0 | 86400 }, idempotencyKey: string): Promise<AgentWebhookSecretRotation>
  testAgentWebhook(agentId: string, webhookId: string, idempotencyKey: string): Promise<WebhookTestReceipt>
  getAgentWebhookEvent(agentId: string, eventId: string): Promise<ApiObject>
  listAgentWebhookDeliveries(agentId: string, webhookId: string, opts?: WebhookDeliveryOptions): Promise<WebhookDeliveryPage>
  getAgentWebhookDelivery(agentId: string, webhookId: string, deliveryId: string): Promise<ApiObject>
  redeliverAgentWebhookDelivery(agentId: string, webhookId: string, deliveryId: string, idempotencyKey: string): Promise<WebhookRedeliveryReceipt>
  redeliverAgentWebhookDeliveries(agentId: string, webhookId: string, input: WebhookBatchRedeliveryInput, idempotencyKey: string): Promise<WebhookBatchRedeliveryReceipt>
```

| 方法 | 说明 |
|---|---|
| `getUsage` | 每个选项按同名的 snake_case query 参数发送。Usage 限于当前 key 的 scope。`totals`、每个 group 和每条 record 都用 `amount` 报告花费，是 USD 小数字符串；`credits` 已弃用。继续查询时，用相同的过滤条件带上返回的 `snapshot` 和 `cursor`。见 [Usage](./usage.md)。 |
| `getBalance` | 组织内所有 Project 共享的余额，需要 Platform key。`available_amount` 是两位小数的 USD 字符串。 |
| `getRunOutput` | Session 中一次 run 的输出。把返回的 cursor 传回去继续读取。 |
| `getApproval` / `getCustomToolCall` | 读取一条记录，已结束和待处理的都可以。 |
| `listApprovalPage` / `listCustomToolCallPage` | 按 API 原样返回一页 cursor 分页，带 `next_cursor` 和 `has_more`。把 `next_cursor` 作为 `cursor` 传回时保持相同的过滤条件。 |
| `listAgentWebhooks` | endpoint 列表在 `webhooks` 中。 |
| `createAgentWebhook` | 安全保存非 null 的 `signing_secret`；幂等重放可能返回 `null`。 |
| `updateAgentWebhook` / `deleteAgentWebhook` | 以 `POST .../update` 和 `POST .../delete` 发送。 |
| `rotateAgentWebhookSecret` | `revoke_previous_after` 为 `86400` 时旧 secret 保留 24 小时，为 `0` 时立即撤销。 |
| `testAgentWebhook` | `202` receipt 只确认入队，不代表投递成功。把它的 `receipt_id` 传给 `listAgentWebhookDeliveries(agentId, webhookId, { receiptId })`，只读取这次测试的投递。 |
| `getAgentWebhookEvent` | 在授权范围内读取一个事件，它不挂在某个 endpoint 下。 |
| `redeliverAgentWebhookDelivery` / `redeliverAgentWebhookDeliveries` | 把已有事件重新排入投递队列，不会重新运行 Agent。 |

创建、轮换 secret、测试和重新投递都需要稳定的幂等 key。响应保留未知字段。action page 保留分页，原有数组方法保持返回类型。MCP tool override 接受 `requireConfirmation?: boolean`。完整的接收和管理流程见 [Webhooks](../build/webhooks.md)。
