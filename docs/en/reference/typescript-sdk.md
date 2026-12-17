---
description: Look up TypeScript SDK methods, thinking types, helpers, and errors for public API workflows.
---

# TypeScript SDK reference

Client methods, resource types, and helpers exported by `@zoowork-ai/sdk`.

This reference applies to TypeScript SDK **0.15.0+**.

This page is the reference. For task-shaped guidance start at [Agents](../build/agents.md),
[Sessions](../build/sessions.md), or the [Quickstart](../get-started/quickstart.md).

## Install

```bash
pnpm add @zoowork-ai/sdk
```

```bash
npm install @zoowork-ai/sdk
```

The package is `@zoowork-ai/sdk`. It ships **ESM only** and is compiled to ES2022, so set
`"type": "module"` in your `package.json`.

### Runtimes

The SDK has **zero runtime dependencies**. It uses the platform `fetch`, Web Streams, and
`TextDecoder` and nothing else, so it runs anywhere those exist:

| Runtime | Notes |
|---|---|
| Node.js 22 or later | Supported runtime, with built-in `fetch` and `ReadableStream`. Use the latest security release of your line; see the [Quickstart prerequisites](../get-started/quickstart.md#prerequisites). A patched Node.js 22 or later also runs the Quickstart's `.mts` file directly, without a separate compilation step. |
| Cloudflare Workers, Deno, Bun, other edge runtimes | Supported by construction. The SSE parser is written against Web Streams, not Node streams. |
| Browsers | The API key authorizes access to your organization's agents and sessions. Keep it on your server; call ZooWork through your own backend. |

### Injecting `fetch`

`ZooworkConfig.fetch` replaces `globalThis.fetch` for every request the client makes,
including the SSE stream. Use it to bind a runtime-specific fetch, to add tracing, or to
serve canned responses in tests.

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

The signature is `(input: string, init?: RequestInit) => Promise<Response>`. The first
argument is always a fully resolved URL string, never a `Request` object. A fetch you supply
for streaming must return a `Response` with a readable `body`.

## `createZooworkClient(config)`

```ts
function createZooworkClient(cfg?: ZooworkConfig): ZooworkClient
```

Returns a `ZooworkClient`. No connections are opened, no requests are made, and a missing API
key throws at construction; everything else is validated on first use. Constructing a client
with a bad key succeeds; the first call fails with `401`.

```ts
import { createZooworkClient } from '@zoowork-ai/sdk'

const client = createZooworkClient({ apiKey: process.env.ZOOWORK_API_KEY })
```

Clients are cheap. Create one per process and share it.

Get an API key and add funds in [ZooWork Platform](https://platform.zoowork.ai); see [Authentication](../get-started/authentication.md) for setup. The key selects an organization and Project. It does not replace your application's end-user authorization: authenticate end users and authorize each Agent and Session access.

### `ZooworkConfig`

```ts
interface ZooworkConfig {
  apiKey?: string
  baseUrl?: string
  auth?: ZooworkAuth
  fetch?: (input: string, init?: RequestInit) => Promise<Response>
}
```

Every field is optional, and with `ZOOWORK_API_KEY` exported so is the whole object:
`createZooworkClient()` is a valid call.

| Field | Type | Required | Notes |
|---|---|---|---|
| `apiKey` | `string` | no | Your API key from ZooWork Platform. Resolution order: this option, then `ZOOWORK_API_KEY`. |
| `baseUrl` | `string` | no | The API base **including the version prefix**. Resolution order: this option, then `ZOOWORK_BASE_URL`, then `DEFAULT_BASE_URL` (`https://clawapi.ecap.gsmo.ai/service/v1`). Set it only to target a different deployment. Trailing slashes are stripped; paths such as `/models` and `/agents/{id}/sessions` are appended directly. |
| `auth` | `ZooworkAuth` | no | Advanced. `{ apiKey }` here is equivalent to the top-level `apiKey`, and beats it if you pass both. See below. |
| `fetch` | function | no | Defaults to `globalThis.fetch`. |

### `ZooworkAuth`

```ts
type ZooworkAuth = { serviceToken: string } | { apiKey: string }
```

**Use `{ apiKey }` for public API requests.** The client sends it as `Authorization: Bearer <key>` on every request, including the SSE stream.

```ts
auth: { apiKey: process.env.ZOOWORK_API_KEY! }
```

## Methods

`ZooworkClient` groups its methods the way this section does. Everything
the wire nests under an agent - sessions, events, approvals, schedules, `wake`, `exec` - takes
`agentId` first. The skill registry and Environments are top-level resources and take none.

**Models**

| Method | Returns | What it does |
|---|---|---|
| `listModels()` | `Promise<ModelInfo[]>` | Lists the model catalog available to your key. Select an alias whose `selectable` is not `false`. |

**Agents**

| Method | Returns | What it does |
|---|---|---|
| `createAgent(input, idempotencyKey?)` | `Promise<AgentRecord>` | Creates an agent. Returns the **flat create receipt**, not the read projection. The agent comes back stopped. |
| `listAgents(opts?)` | [`AgentPagePromise`](#listagentsopts) | Lists Agents within the key's organization, Project, and owner scope. By-ID access uses the same scope. `opts.labels` filters on declared labels, `opts.page` is 1-based, and page size is fixed at 100. |
| `getAgent(agentId)` | `Promise<AgentRecord>` | Reads an agent. Returns the **projection**: config under `declared`, version at `status.config_version`. |
| `updateAgent(agentId, sections)` | `Promise<AgentRecord>` | PUTs the named declared sections, merging per section. Every configuration write bumps `config_version`, including identical values; ownership-only writes do not. |
| `deleteAgent(agentId)` | `Promise<void>` | Soft-deletes the agent. Does not stop it. |
| `startAgent(agentId)` | `Promise<{ warnings: string[] }>` | Flips `desired_state` to `running`. Required before any session call. |
| `stopAgent(agentId)` | `Promise<{ warnings: string[] }>` | Flips `desired_state` to `stopped`. |
| `waitUntilRunning(agentId, opts?)` | `Promise<AgentRecord>` | Polls `status.desired_state` until it reads `running`, then hands back that projection. Defaults: 30s budget, 500ms between polls. Throws `408`/`timeout`. |
| `listAgentSkills(agentId, opts?)` | `Promise<AgentSkill[]>` | Lists the skills resolved onto the agent. |
| `putAgentSkill(agentId, skillId, opts?)` | `Promise<{ config_version?: number; warnings?: string[] }>` | Creates or updates an assignment for a Skill visible to the key. See [Skills](../build/skills.md). |
| `deleteAgentSkill(agentId, skillId)` | `Promise<void>` | Detaches a skill. |

- [Share and install Agents](#agent-sharing)
- [Agent Apps](#agent-apps)

**Channels (deprecated)**

Channels are deprecated; new integrations should [connect the chat platform from their backend](../build/sessions.md#chat-platforms). Each Agent has one connection per platform. Omit `account`, or pass `'default'`; other names return `400 channel.account_invalid`. See [Channels](../build/channels.md).

| Method | Returns | What it does |
|---|---|---|
| `listChannels(agentId)` | `Promise<AgentChannel[]>` | Lists the Agent's connections with their `health` and `status`. |
| `addChannel(agentId, input)` | `Promise<AgentChannel>` | Connects Slack, WeCom, Feishu, or DingTalk from app credentials in `config`. |
| `updateChannel(agentId, platform, input?)` | `Promise<AgentChannel>` | Changes `enabled`, `dm_policy`, or `group_policy`; returns the new state. |
| `removeChannel(agentId, platform, opts?)` | `Promise<void>` | Removes the platform's connection. Succeeds when there is none. |
| `startChannelSetup(agentId, platform, input?)` | `Promise<ChannelSetupSession>` | Starts QR setup for `feishu`, `wecom`, or `weixin`. |
| `pollChannelSetup(agentId, platform, sessionId)` | `Promise<ChannelPollResult>` | Reads one setup request; the poll that observes the confirmation saves the connection. |
| `cancelChannelSetup(agentId, platform, sessionId)` | `Promise<void>` | Cancels a setup request. |
| `waitForChannelSetup(agentId, platform, sessionId, opts?)` | `Promise<ChannelPollResult>` | Polls until the status leaves `pending`. Defaults to 600 s; pass `timeoutMs` from `expires_in`. |
| `startFeishuSetup` / `pollFeishuSetup` / `cancelFeishuSetup` / `waitForFeishuSetup` | as above | Feishu aliases for the four guided-setup methods above. |

**Skill registry**

On deployments with Project-key registry support, named Project keys create and modify their own `project` Skills; Default Project keys create and modify Organization-shared `org` Skills. Listing includes visible read-only records as well. Non-writable IDs return `404 service_api.not_found` for version publishing and deletion; this is not a blanket Platform-key restriction. See [Skills](../build/skills.md) for deployment verification and the complete workflow.

| Method | Returns | What it does |
|---|---|---|
| `uploadSkill(zip, opts)` | `Promise<SkillRecord>` | Submits a ZIP and metadata to create a registry Skill. Named Project uploads use `project`; Default Project uploads use `org`. Older installed SDK types only accept `org` or `personal`; use the documented multipart HTTP fallback if `project` is absent. |
| `uploadSkillVersion(skillId, zip, opts?)` | `Promise<SkillVersionRecord>` | Submits a ZIP as another version of a registry Skill. |
| `listSkills(opts?)` | `Promise<SkillRecord[]>` | Lists registry records, with name query `q` and 1-based `page` options. |
| `deleteSkill(skillId)` | `Promise<void>` | Requests deletion of a registry Skill. |

**Sessions and events**

| Method | Returns | What it does |
|---|---|---|
| `createSession(agentId, input, idempotencyKey?)` | `Promise<SessionRecord>` | Opens a session. Requires a running agent, else `409 agent_not_running`. |
| `getSession(agentId, sessionId, opts?)` | `Promise<SessionRecord>` | Reads a session, optionally with the at-rest transcript. |
| `getSessionModel(agentId, sessionId)` | `Promise<SessionModel>` | Reads the Session model, thinking level, writable options, and both versions. |
| `updateSessionModel(agentId, sessionId, update)` | `Promise<SessionModel>` | Updates the model or thinking for the [next turn](../build/session-operations.md#session-model). |
| `listSessions(agentId, opts?)` | `Promise<SessionRecord[]>` | One agent's sessions through the legacy numeric-page lane: newest first by `updated_at`, 50 per page, `page` 1-based. Each row carries `run_status` and omits `status`. |
| `listSessionPage(agentId, opts?)` | `Promise<SessionListPage>` | Selects the filtered cursor lane. Start without a cursor (the SDK sends `sls1:0`), then pass `next_cursor`; `limit` is 1–100. Supports channel exclusion, surface inclusion, runtime-mode, archive, and deleted-tombstone filters. Cursors are opaque and bound to the agent and complete filter scope. |
| `archiveSession(agentId, sessionId)` | `Promise<{ session_id?: string; archived: boolean }>` | Stamps `archived_at`. Afterwards writes are `409 session_archived` while reads keep working. Interrupt an in-flight run first. |
| `deleteSession(agentId, sessionId)` | `Promise<void>` | Soft-deletes the session (204), cancelling an in-flight run first. Transcripts and events survive for audit. |
| `postEvents(agentId, sessionId, events)` | `Promise<{ events: { id?: string \| null; type?: string; accepted?: boolean; [k: string]: unknown }[] }>` | Writes user or system events into a session; accepted events echo back as full event objects. |
| `listEvents(agentId, sessionId, opts?)` | `Promise<SessionEvent[]>` | Reads the unified event log, your own inputs included. **One page per call.** |
| `listEventsPage(agentId, sessionId, opts?)` | `Promise<SessionEventPage>` | The same page WITH its `hasMore`/`nextCursor` — the hand-paging primitive. |
| `listAllEvents(agentId, sessionId, opts?)` | `Promise<SessionEvent[]>` | Every durable event, following the server's cursor. Reach for this rather than paging `listEvents` by hand. |
| `streamEvents(agentId, sessionId, opts?)` | `AsyncGenerator<SessionEvent>` | Streams durable events over SSE, resumable with `cursor`. |

**Application-executed custom tools**

| Method | Returns | What it does |
|---|---|---|
| `listCustomToolCalls(agentId, { status: 'pending' })` | `Promise<CustomToolCallRecord[]>` | Recovers pending application-executed calls for one agent. Only `pending` is accepted as a filter. |
| `resolveCustomToolCall(agentId, callId, input)` | `Promise<CustomToolCallRecord>` | Posts 1–16 text, JSON, or base64 image result blocks. A `202` response with `signaled: true` means delivery was accepted; the row can remain pending until the run consumes it. |

**Approvals**

| Method | Returns | What it does |
|---|---|---|
| `listApprovals(agentId, opts?)` | `Promise<ApprovalRecord[]>` | Lists tool calls waiting for a decision. `opts.status` may only be omitted or `'pending'`, so resolved records are not returned. This REST resource is separate from the `user.tool_confirmation` event path. |
| `resolveApproval(agentId, approvalId, input)` | `Promise<ApprovalRecord>` | Sends an allowed `decision` and optional `resolvedBy`. A `202` receipt with `signaled: true` can still be `pending`; keep reading events for execution progress. See [Permission policies](../build/permissions.md). |

**System prompt**

| Method | Returns | What it does |
|---|---|---|
| `getSystemPrompt(agentId)` | `Promise<SystemPromptInfo>` | The system-prompt pin as declared and the rendered template in effect. A fresh agent is born pinned to the active platform version; `declaration: null` marks a pre-templates agent still on virtual legacy behaviour. |
| `previewSystemPrompt(agentId, input)` | `Promise<SystemPromptPreview>` | Assembles the exact prompt for runtime facts you supply, without touching any session - deterministic, `transcript` always `[]`, one hash per template slot in `slot_hashes`. Six input fields are required, and omitting any one is a 400 naming it: `config_version` (must be the agent's current one, else `409 config_version_changed`), `now_ms`, `session_id`, `model_display`, `workspace_dir`, and `tool_names`. `channel`, `chat_type`, `session_key`, and `subagent` are optional. |
| `upgradeSystemPrompt(agentId, input)` | `Promise<SystemPromptUpgrade>` | Moves the pin. `expected_config_version` is a required CAS (stale is `409 config_version_changed` - read fresh, then upgrade); omit `template_version` for the currently active platform version. The 200 receipt carries the new `config_version`. |

**Artifacts**

Artifacts are published by the agent's own in-loop tools, such as `deliver_files`; these methods
manage what it produced. The first artifact call on an agent costs one extra `getAgent()`,
cached per agent afterwards. An agent whose projection carries no ownership fails that
derivation with a `ZooworkError` of `status: 500` and `type: 'ownership_unavailable'` -
synthesized locally, so no server response explains it.

| Method | Returns | What it does |
|---|---|---|
| `listArtifacts(agentId, opts?)` | `Promise<ArtifactPage>` | One page (`{artifacts, page, has_more}`) - and unlike `listEvents`, `has_more` tells you when it truncated. `limit` defaults to 50, capped at 100; filter with `sessionId`, `sourcePath`, `createdBefore`. |
| `getArtifact(agentId, artifactId)` | `Promise<ArtifactRecord>` | One artifact row. Its `status` is `pending`, `ready`, `failed`, or `deleted`, and only a `ready` row carries a resolvable `url`. Foreign and unknown ids are both 404. |
| `downloadArtifact(agentId, artifactId)` | `Promise<{ artifact_id?: string; url?: string }>` | Returns an access URL for a `ready` artifact. Treat it as a bearer capability. Resolver URLs check deletion/access version; previously issued presigned object-store URLs are not guaranteed to be immediately revoked on deletion. The URL need not change on every call. A row that never finalized answers `409 artifact_not_ready`. See [Files and artifacts](../build/files.md). |
| `deleteArtifact(agentId, artifactId)` | `Promise<ArtifactRecord>` | Deletes one artifact and returns the row as the engine leaves it. |

**Automation: schedules and wake**

| Method | Returns | What it does |
|---|---|---|
| `listSchedules(agentId)` | `Promise<ScheduleRecord[]>` | The agent's schedules. The list answers the scheduler's own describe shape with the camelCase projection merged on top - read defensively. |
| `createSchedule(agentId, input, idempotencyKey?)` | `Promise<ScheduleRecord>` | Creates a schedule. `201` with a receipt carrying public `schedule_id` and deprecated compatibility `schedule_name`, not the full definition. Schedules stay defined after `stopAgent()` and `deleteAgent()`, and their firings are skipped with reason `runtime_stopped` while the Agent is not running; delete them yourself. |
| `getSchedule(agentId, scheduleId)` | `Promise<ScheduleRecord>` | Reads one schedule, in the camelCase read vocabulary. Use the public `schedule_id`; read cadence from the normalized projection. |
| `updateSchedule(agentId, scheduleId, update)` | `Promise<ScheduleRecord>` | Replaces the definition. To change the cadence send `schedule`, never the `scheduleSpec` a read hands you - that one answers `200` and is silently ignored. The SDK strips all six refused fields, so a read-tweak-write round trip works from JavaScript too. |
| `deleteSchedule(agentId, scheduleId)` | `Promise<void>` | Deletes a schedule. Like `updateSchedule`, it carries no cross-timeout idempotency guarantee - reconcile by listing rather than blind-retrying. |
| `triggerSchedule(agentId, scheduleId)` | `Promise<{ schedule_name?: string; triggered: boolean }>` | Requests one extra firing of an enabled schedule. Disabled schedules are skipped even if the receipt says `triggered: true`; the receipt is not a run result. |
| `listScheduleRuns(agentId, scheduleId, opts?)` | `Promise<ScheduleRun[]>` | Past fires, newest first. `limit` defaults to 20 and is capped at 100. Rows mix two shapes - switch on `source`. |
| `wake(agentId, input)` | `Promise<WakeResult>` | Pushes a reminder into the agent's heartbeat queue. `next-heartbeat` (the default) only writes the pending row; `now` also kicks the heartbeat schedule and is `409` when no heartbeat is enabled. A third option, `deliverToUser: false`, keeps the reminder internal to the agent's own reasoning. `WakeResult` is `{ mode, queued, triggered }`; `triggered` is meaningful only in `now` mode, and reports whether the heartbeat was actually kicked. |

`ScheduleInput` requires three fields. `schedule_id` is yours to choose, matching
`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$` - re-creating the same id with a *different* definition is
a `409`. `schedule` is the cadence. The example uses `payload.kind: 'agentTurn'`. The management HTTP parser also accepts `systemEvent` and `command`; these have different execution and caller restrictions. Follow [Schedules](../build/schedules.md) rather than assuming the kinds are interchangeable.

```ts
await client.createSchedule(agentId, {
  schedule_id: 'daily-digest',
  schedule: { kind: 'cron', expr: '0 9 * * *', tz: 'Asia/Shanghai' },
  payload: { kind: 'agentTurn', message: 'Summarise yesterday.' },
  sessionTarget: 'isolated',
})
```

The optional fields are `sessionTarget`, `delivery`, `enabled`, `deleteAfterRun`, and
`jobKind`. `sessionTarget` decides where the turn runs: omit it or pass `'isolated'` for a
fresh session per fire, or `session:<id>` to target an existing session of this agent. It is
**immutable** after create.

Use the public `schedule_id` in create, get, and list responses for subsequent operations. Older projections can also include `name` and a fully qualified `scheduleId`; treat those as compatibility fields, not the preferred public ID. The cadence is available in `scheduleSpec.cronExpressions[0]`, and the execution target is reflected in `execution.kind`. Do not send read projections back as create/update input.

`updateSchedule` refuses six fields, as compile errors and again by stripping them at runtime.
Two are the read shapes just described, `scheduleSpec` and `sessionTarget`. The other four -
`execution`, `originMetadata`, `contextSnapshot`, and `creatorPrincipalRef` - are server-derived
and answer `400 execution, originMetadata, creatorPrincipalRef, and contextSnapshot are
server-derived`. Every one of them is something `getSchedule()` hands you, which is why a
hand-written round trip needs the list and an SDK round trip does not.

**Exec**

| Method | Returns | What it does |
|---|---|---|
| `exec(agentId, args)` | `Promise<ExecResult>` | Runs argv - not a shell string - in the agent's sandbox, cwd fixed to `/workspace`. **A non-zero exit is still HTTP 200**: this promise resolves, so check `exit_code`. Requires an agent-scope sandbox and a rendered config: a session-scope agent is `409 exec_requires_agent_scope`, an unrendered one is `409 exec_config_not_ready`. |
| `uploadFile(agentId, path, content)` | `Promise<UploadFileResult>` | Copies a `Uint8Array`, `ArrayBuffer`, `Blob`, or string into the agent's `/workspace` through `exec` and resolves to `{ path, size, sha256 }` after verifying the SHA-256 in the sandbox. A relative `path` resolves against `/workspace`. Suits files up to a few megabytes and has `exec`'s sandbox requirements. See [Files](../build/files.md#send-a-file-to-the-agent). |

The command times out after 300 seconds, and `stdout` and `stderr` are each truncated at
200,000 characters. Neither limit is reported to you as an error, so a long-running or chatty
command comes back looking like a short one.

**Environments**

Platform keys cannot call the root `/environments` routes; these methods return 404. Agents use the managed default sandbox without creating an Environment. The table retains the SDK contracts; see [Environments](../build/environments.md) for availability.

| Method | Returns | What it does |
|---|---|---|
| `listEnvironments(opts?)` | `Promise<EnvironmentRecord[]>` | Lists Environment records, with a 1-based `page` option. |
| `getEnvironment(environmentId)` | `Promise<EnvironmentRecord>` | Reads one Environment record. |
| `createEnvironment(input, idempotencyKey?)` | `Promise<EnvironmentRecord>` | Submits an Environment definition and its initial configuration. |
| `archiveEnvironment(environmentId)` | `Promise<EnvironmentRecord>` | Requests archival of an Environment. |
| `createEnvironmentVersion(environmentId, config, idempotencyKey?)` | `Promise<EnvironmentVersionRecord>` | Submits another configuration version for an Environment. |
| `getEnvironmentVersion(environmentId, version, opts?)` | `Promise<EnvironmentVersionRecord>` | Reads one version, optionally selecting `opts.resourceClass` (`starter`, `pro`, or `ultra`). |

**Vault (beta)**

Needs SDK 0.15.0+ and a Platform API key. See [Vault (beta)](#vault-beta).

| Method | Returns | What it does |
|---|---|---|
| `createVault`, `listVaults`, `getVault`, `updateVault`, `archiveVault`, `deleteVault` | `Promise<VaultRecord>`, `Promise<VaultPage>`, or `Promise<void>` | Manage org or project Vaults within your key's scope. |
| `createVaultCredential`, `listVaultCredentials`, `getVaultCredential`, `updateVaultCredential`, `archiveVaultCredential`, `deleteVaultCredential` | `Promise<VaultCredentialRecord>`, `Promise<VaultCredentialPage>`, or `Promise<void>` | Manage the MCP credentials in a Vault. Responses never include the secret. |
| `validateVaultCredential(vaultId, credentialId)` | `Promise<VaultCredentialValidation>` | Probes the credential's MCP server. |
| `revokeSessionVaultBinding(agentId, sessionId, opts)` | `Promise<VaultBinding>` | Stops one Session from using its Vault credentials. |
| `createVaultOffboarding(input, opts)`, `getVaultOffboarding(offboardingId)` | `Promise<VaultOffboarding>` | Revokes a leaving user's Sessions in the background and reports progress. |

Only the methods with a section below need behavioral notes beyond their signature. The rest
are one-call operations described by the table.

All snippets below assume:

```ts
import { createZooworkClient } from '@zoowork-ai/sdk'

const client = createZooworkClient({ apiKey: process.env.ZOOWORK_API_KEY })
```

---

### `listModels()`

```ts
listModels(): Promise<ModelInfo[]>
```

No parameters. Returns the runtime model catalog as a flat array; the SDK accepts both the
bare-array and the `{ models: [...] }` wire shapes and always hands you an array.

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

Pass a `model` value verbatim into `resource.model.primary`. Do not hardcode the underlying
provider model name behind the alias. Only select rows whose `selectable` is not `false`.
Lifecycle rows may remain visible for existing Agents after new selection is disabled; selecting
one returns `409 model_not_selectable`. When present, `expired_fallback_to` names its replacement.

---

### `createAgent(input, idempotencyKey?)`

```ts
createAgent(
  input: { resource: AgentResource; ownership?: Ownership },
  idempotencyKey?: string,
): Promise<AgentRecord>
```

| Parameter | Type | Notes |
|---|---|---|
| `input.resource` | `AgentResource` | The configuration. `name` is required. |
| `input.ownership` | `Ownership` | Omit it when creating an Agent. The public gateway derives ownership from the key. |
| `idempotencyKey` | `string` | Sent as the `Idempotency-Key` header. Omitted entirely when you do not pass it. |

Returns the **create receipt**: a flat object with `agent_id`, a top-level `config_version`,
`ownership`, and `resolved_skills`. It carries no `declared` and no `status`.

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

The new agent is **stopped**: `createSession()` before `startAgent()` is
`409 agent_not_running`. See [Quickstart](../get-started/quickstart.md).

The `config_version` on this receipt goes stale immediately - a receipt saying `1` is commonly
followed by a `getAgent()` saying `3`. See [Errors and retries](./errors.md).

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

Await the request to get one page, or use `for await` directly on it to fetch all matching
agents. The resolved page also supports async iteration and `iterPages()`.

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

`data` contains only the current page. `page`, `page_size`, and `total` come from the API;
the SDK derives `next_page`, a number or `null` at the end. Page numbers start at 1 and page
size is fixed at 100; there is no `limit` option or string cursor. `getNextPage()` preserves
label filters and rejects when there is no next page. Breaking iteration stops further
requests. HTTP errors and invalid or non-advancing pagination metadata reject the operation.
Concurrent additions or deletions can shift page contents; iteration is not a snapshot.

**Migration:** change `const agents = await client.listAgents(opts)` to
`const { data: agents } = await client.listAgents(opts)` for one page. Use `for await` for all
matches. See [List your agents](../build/agents.md#list-your-agents) for the full example.

---

### `getAgent(agentId)`

```ts
getAgent(agentId: string): Promise<AgentRecord>
```

Returns the **read projection**, which is a different shape from the create receipt: the
configuration is under `declared`, the version is at `status.config_version`, and there is no
top-level `config_version` and no top-level `name`.

```ts
const agent = await client.getAgent(agentId)

console.log(agent.declared?.name)            // 'research-agent'
console.log(agent.status?.desired_state)     // 'running'
console.log(agent.status?.config_version)    // 3
```

Write one accessor that covers both shapes and use it everywhere:

```ts
import type { AgentRecord } from '@zoowork-ai/sdk'

const configVersion = (a: AgentRecord): number | undefined =>
  a.status?.config_version ?? a.config_version
```

An unknown, soft-deleted, or out-of-scope Agent ID returns 404. The public Agent route uses
`service_api.not_found`; match the status as well as the code. See [Errors](./errors.md).

---

### `updateAgent(agentId, sections)`

```ts
updateAgent(agentId: string, sections: Record<string, unknown>): Promise<AgentRecord>
```

PUTs the declared sections you name and returns the read projection.

**Sections you omit are preserved.** Plain-object sections shallow-merge one level; arrays
and scalars replace. For example, with existing labels `{ tier: 'free', region: 'apac' }`:

```ts
const updated = await client.updateAgent(agentId, { labels: { tier: 'paid' } })

console.log(updated.declared?.name)   // unchanged - `name` was not in the body
console.log(updated.declared?.labels) // { tier: 'paid', region: 'apac' } - omitted key preserved
```

`tool_policy` and `system_prompt` are the exceptions even to that: every PUT naming one
replaces it wholesale. See [Tools](../build/tools.md).

**Configuration writes increment `config_version`, including identical values; ownership-only
writes do not.** Add a positive `expected_config_version` to `sections` to check the version
atomically with the write. Read it as `agent.status?.config_version ?? agent.config_version`.
A mismatch returns `409 active_config_changed` without changing configuration. Re-read and
recompute the intended change before retrying. The precondition is not stored in `declared`.
Omit it for unconditional last-write-wins updates. See the [update example](../build/agents.md#update-only-the-version-you-read)
and [Errors and retries](./errors.md).

`skills`, `credentials`, and unknown fields in the PUT body return `400`.

---

### `deleteAgent(agentId)`

```ts
deleteAgent(agentId: string): Promise<void>
```

Soft-deletes the Agent and resolves with nothing on the first 204. Repeated deletion returns
404 through the public API; see [safe retry conditions](./errors.md#what-is-safe-to-retry). After deletion,
`getAgent()` returns `404 not_found`.

It does **not** stop the agent, cancel running workflows, delete schedules, or release the
sandbox - stop first, then delete. See [Agents](../build/agents.md).

---

### `startAgent(agentId)`

```ts
startAgent(agentId: string): Promise<{ warnings: string[] }>
```

Flips `desired_state` to `running`. This is the precondition for `createSession()` and
`postEvents()`.

```ts
const { warnings } = await client.startAgent(agentId)
console.log(warnings)
// [] or informational messages about follow-up work
```

Successful responses can contain warnings; they are not guaranteed on every call.
HTTP failures still throw. Do not treat a rejected call as a warning-only success.
See [Agents](../build/agents.md).

Then wait for `status.desired_state === 'running'`, and never for `status.actual_state`. That
wait is a method - do not write the loop yourself:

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

| Parameter | Type | Default | Notes |
|---|---|---|---|
| `opts.timeoutMs` | `number` | `30_000` | Maximum time to wait for the running state. |
| `opts.intervalMs` | `number` | `500` | Gap between polls. |
| `opts.signal` | `AbortSignal` | - | Cancels the wait, including the request in flight. |

It polls `getAgent()` and resolves with the first projection that reads `running`. On timeout
it throws a `ZooworkError` with `status: 408` and `type: 'timeout'`; on abort, `status: 0` and
`type: 'aborted'`. **Both are synthesized locally** - the server never sends either, and the
abort does not leak a `DOMException`.

---

### `stopAgent(agentId)`

```ts
stopAgent(agentId: string): Promise<{ warnings: string[] }>
```

Flips `desired_state` to `stopped`, with the same warning behaviour as `startAgent()`. After
a stop, `createSession()` on that agent returns `409 agent_not_running`.

```ts
const { warnings } = await client.stopAgent(agentId)
```

A stop request can fail after the desired state changes. Read the Agent again before retrying;
`desired_state: 'stopped'` alone does not prove cleanup completed.

---

### `listAgentSkills(agentId, opts?)`

```ts
listAgentSkills(agentId: string, opts?: { verbose?: boolean }): Promise<AgentSkill[]>
```

| Parameter | Type | Notes |
|---|---|---|
| `opts.verbose` | `boolean` | Sends `?verbose=true`, which also returns ineligible and excluded entries. |

Returns the skills resolved and merged onto the agent, unwrapped from the wire's
`{ skills: [...] }` envelope.

```ts
const skills = await client.listAgentSkills(agentId)
console.log(skills.length, skills.map((s) => s.name).slice(0, 5))
```

Global Skills are included by default unless `include_global_skills` is `false`. Read the resolved list and each entry's eligibility before adding an assignment.

---

### `putAgentSkill(agentId, skillId, opts?)`

```ts
putAgentSkill(
  agentId: string,
  skillId: string,
  opts?: { enabled?: boolean; versionPin?: number | null },
): Promise<{ config_version?: number; warnings?: string[] }>
```

| Parameter | Type | Default | Notes |
|---|---|---|---|
| `opts.enabled` | `boolean` | `true` | Sent as `enabled` in the body. |
| `opts.versionPin` | `number \| null` | `null` | Sent as `version_pin` in the body. |

```ts
const { config_version } = await client.putAgentSkill(agentId, 'skl_yourown', { enabled: true })
```

The Skill must be visible to the key: global Skills, organization Skills in the same organization, Project Skills in the same organization and named Project, or personal Skills owned by the key's owner with no organization or the same organization. An unknown or inaccessible ID returns 404. Registry content management is separate and follows the key-specific write scope on supporting deployments.

Call `listAgentSkills()` after updating the assignment to confirm its resolved version and eligibility.

---

### `deleteAgentSkill(agentId, skillId)`

```ts
deleteAgentSkill(agentId: string, skillId: string): Promise<void>
```

Deletes the explicit assignment and resolves with nothing. Subject to the same visibility rule as `putAgentSkill()`. Deleting a global Skill's assignment restores its default behavior; it does not remove the Skill from the global catalog. To exclude it, use an assignment with `enabled: false`.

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

| Parameter | Type | Notes |
|---|---|---|
| `input.initial_events` | `OutboundEvent[]` | Accepts only `user.message`, at most 50 entries. Supplying one starts the first turn immediately. |
| `input.metadata` | object | Arbitrary JSON stored with the session and echoed by `getSession()`. Nothing interprets it. You cannot add to it later. |
| `input.isolation` | `'shared' \| 'session'` | Fixed for the Session's life. Omitted means `shared` without Vault fields. `session` gives the Session its own workspace, Memory, and Artifacts; see [Session isolation](../build/per-user-agents.md#session-isolation). |
| `idempotencyKey` | `string` | Sent as the `Idempotency-Key` header. Required with Vault fields. |

The Vault fields (`vault_ids`, `credential_bindings`, `external_user_ref`,
`vault_binding_options`) use a second overload; see
[`createSession` with Vault fields](#createsession-with-vault-fields).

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

`session_id` is opaque. Do not require a resource prefix; `api:` belongs to `session_key`.
The create receipt has `status: "running"` and no `run_status`. Read `run_status` from a later
`getSession()` call or from a `listSessions()` row when you need the latest run state.

The agent must be running. Against a stopped agent this throws
`ZooworkError` with `status: 409` and `type: 'agent_not_running'`.

Derive the idempotency key from something stable in your own system, never from a value
generated at call time. See [Errors and retries](./errors.md).

---

### `getSession(agentId, sessionId, opts?)`

```ts
getSession(
  agentId: string,
  sessionId: string,
  opts?: { history?: boolean; limit?: number },
): Promise<SessionRecord>
```

| Parameter | Type | Notes |
|---|---|---|
| `opts.history` | `boolean` | Only `true` is sent, as `?history=true`. Adds the at-rest transcript. |
| `opts.limit` | `number` | Number of most recent transcript rows. Server default 100, maximum 500. Only meaningful with `history: true`. |

```ts
import { messageText } from '@zoowork-ai/sdk'

const s = await client.getSession(agentId, sessionId, { history: true, limit: 20 })

console.log(s.run_status)  // 'succeeded'  <- latest run state
console.log(s.status)      // null         <- legacy field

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

Writes events into an existing session. Responds `202` with one entry per event, unwrapped
from the wire envelope; an absent list becomes `[]`. An accepted event comes back as the full
event object the history will show (with its `seq`); an unaccepted one stays a
`{ id, type, accepted: false }` receipt.

The write path accepts five types: `user.message`, `user.interrupt`, `system.message`,
`user.tool_confirmation`, and `user.custom_tool_result`. The last one is the event-form
alternative to `resolveCustomToolCall()`; see [Tools](../build/tools.md#application-executed-custom-tools).

```ts
await client.postEvents(agentId, sessionId, [
  { type: 'user.message', content: 'What is my display name?' },
])
```

`accepted` means the event was queued, not that a turn finished. A turn ends at
`run.finished`.

**`user.interrupt` against a live run aborts it**: the response carries `accepted: true` and
the run ends with `run.finished` whose `payload.status` is `aborted`.

```ts
const r = await client.postEvents(agentId, sessionId, [{ type: 'user.interrupt' }])
console.log(r.events[0]?.accepted)
```

With no run in flight, `user.interrupt` answers `accepted: false`. **That is a no-op, not an
error** - nothing throws, and there is nothing to handle.

**`system.message` reaches the model on the following turn**, out of band, and carries its
body in `text` rather than `content`. See [Events](../build/events.md).

Give each event an `idempotency_key` (any stable string) and a `postEvents` retried after a
timeout will not deliver it twice.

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

| Parameter | Type | Notes |
|---|---|---|
| `opts.cursor` | `string` | Page cursor — a previous page's `nextCursor` or a streamed event's `cursor`. Listed events carry no per-event cursor. |
| `opts.after` | `number` | Deprecated overload. Selects the engine-only lane, which numbers events differently from the unified `seq` and omits your inputs, so never pass `event.seq` here. Old engine-lane positions only. Cannot be combined with `cursor`. |
| `opts.types` | `string[]` | Server-side filter, joined with commas onto `?types=`. |
| `opts.limit` | `number` | Server default 100, maximum 500. |

Every entry is passed through `normalizeEvent()`, so REST and SSE hand you the identical
`SessionEvent` shape.

```ts
const events = await client.listEvents(agentId, sessionId, { types: ['user.message', 'agent.assistant'] })
```

::: warning One page per call
The server returns 100 events by default and at most 500, and `listEvents` returns exactly
one page — dropping the page's pagination fields. `listEventsPage` is the same call keeping
them:

```ts
listEventsPage(
  agentId: string,
  sessionId: string,
  opts?: { cursor?: string; types?: string[]; limit?: number },
): Promise<{ events: SessionEvent[]; hasMore?: boolean; nextCursor?: string | null }>
// plus a deprecated overload with `after` in place of `cursor`, as on listEvents
```

Feed `nextCursor` back as `cursor` to page by hand; unless you are, use `listAllEvents`.
:::

`listAllEvents` follows the server's `next_cursor` until `has_more` is false, and falls back
to walking `after` on servers without cursor pagination:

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

| Parameter | Type | Notes |
|---|---|---|
| `opts.cursor` | `string` | Start after this position — a saved `nextCursor` or streamed event `cursor`. A walk that starts from a cursor never falls back to `after`. |
| `opts.after` | `number` | Deprecated overload. Forces the engine-only lane and walks it from this engine-lane position; a unified `seq` is not one. Passing both `cursor` and `after` throws `TypeError` before any request. |
| `opts.types` | `string[]` | Same server-side filter as `listEvents`, applied to every page. |
| `opts.pageSize` | `number` | The per-request `limit`. Defaults to 500 and is clamped to it. |

Events come back in ascending `seq`. Guards a hand-rolled loop usually lacks: both lanes stop
(without re-appending) when the cursor fails to advance, so a misbehaving server costs one
extra request instead of a spin; and on the fallback walk, events at or below the cursor are
dropped, so a boundary event replayed at a page edge does not reach you twice.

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

| Parameter | Type | Notes |
|---|---|---|
| `opts.cursor` | `string` | Resume token — a previous event's `cursor`. The server replays from right after it. |
| `opts.after` | `number` | Deprecated overload. Resumes the engine-only lane, whose numbering differs from the unified `seq`. Old engine-lane positions only. |
| `opts.signal` | `AbortSignal` | Aborts the underlying request. When the signal is already aborted the generator returns quietly instead of throwing. |

An async generator of `SessionEvent`. For an existing Session, pass its saved cursor.
Only omit it for a new Session's first turn. Without it, old answers and `run.finished`
replay from the beginning. See the [two-turn example](../build/events.md#streaming-a-turn)
and [missing-cursor recovery limits](../build/events.md#existing-session-without-a-saved-cursor).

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

Four behaviours worth knowing:

- **The stream is session-scoped and does not close when a turn ends.** Break out yourself
  with `isRunFinished`, and always abort the controller when you leave the loop.
- **The server closes the stream on idle.** Reconnect with
  `streamEvents(agentId, sessionId, { cursor: lastCursor })`, tracking `lastCursor` from each
  event's `cursor`. Resume is server-side, so nothing between the two windows is lost. The SDK
  does not reconnect for you.
- **`chat.delta` preview frames are skipped.** They arrive as SSE `event_delta` frames on a
  separate non-durable lane with snapshot-replace semantics, and the SDK drops them. You only
  ever see durable events.
- **Boundary events are de-duplicated.** Each frame's durable `seq` comes from the JSON body,
  falling back to the SSE `id:` line, and the generator discards any event that carries a
  non-negative `seq` no greater than the last one it yielded, so a replayed boundary event on
  reconnect does not reach you twice. A frame that normalizes to `seq: -1` carries no usable
  cursor and is passed through rather than dropped.

A non-2xx stream-open response uses the same `ZooworkError` parser as other calls.
Structured responses can provide `type` and `requestId`; `contentType`, `bodySnippet`,
`cfRay` and `retryable` provide context when present. HTML failures may have no type.
Match status and an available type; never assume every stream failure lacks one.

## Additional contract details

- `OutboundEvent.actor`: `{ ref: string }` for API-session user messages. See the identity and
  isolation limits in [Events](../build/events.md#user-message).
- Interval cadence: `{ kind: 'every', everyMs: 60_000, anchorMs: 0 }`. The obsolete `every`
  field is not converted; migrate explicitly. `ScheduleRun.session_id` is optional.
- `SkillVersionRecord`: `skill_id: string`, `version: string | number`, `state: string`.
  Do not read the create record's `latest_version/status` from a version upload.
- `SessionRecord.run_status` can be null, and `pending_approvals` is an optional count.
- `ApprovalRecord`: optional `requested_at`, `arguments_preview`, `allowed_decisions`,
  `timeout_at`, `resolved_by`, `resolved_at`, `signaled` and `decision`. Legacy
  `created_at` remains type-compatible but is not promised on current responses.
- Custom Environment management is not available with Platform keys; use the managed
  default sandbox. See [Environments](../build/environments.md).
- MCP declarations can opt into runtime context with `context.meta` / `context.headers`, and
  set approval behavior through server-wide `permission` plus exact native-name `tools`
  overrides. Tool-policy patterns accept exact names, global `*`, or one trailing `prefix*`;
  `alsoAllow` remains exact-only.
- Direct DingTalk bindings use `platform: 'dingtalk-connector'` with `clientId` and
  `clientSecret`. Feishu requests accept `permission_admin_enabled`, and channel responses may
  expose document capability sync, provider, scope and administrator-approval state.

## Types

Most response types end with `[k: string]: unknown`. The API is Developer Preview and may add
fields within a version: ignore what you do not recognize rather than failing on it.

The ones that do not are closed on purpose - `SessionEvent`, `SessionHistoryEntry`,
`ToolCall`, `ExecResult`, `WakeResult`, `Ownership`, `EnvironmentConfig`, `AgentResource`,
`OutcomeConfig`, `OutcomeEvaluator`, `SystemPromptDeclaration`, `SSEMessage`, `ZooworkConfig`,
`ZooworkAuth`, `McpContextConfig`, `McpToolPermissionOverride`, `AddChannelInput`,
`UpdateChannelInput`, and `ChannelSetupInput` take no extra keys, and an extra key on them is a
compile error rather than a field that survives to the wire.

The sections here cover the types you handle on the paths this page walks. The skill-registry,
approval, schedule, wake, exec, and Environment types are all in the
[complete export list](#complete-export-list), with field-level details in the
JSDoc your editor shows on hover - `ScheduleRecord` and `ScheduleUpdate` especially, because
the write shape and the read shape of a schedule are different documents.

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

| Field | Notes |
|---|---|
| `seq` | Durable sequence that orders events; it is not a resume position. The deprecated `after` lane numbers events differently, so never pass `seq` as `after`. `-1` means no usable sequence was supplied. |
| `cursor` | Opaque resume token, set only on events from `streamEvents`. Pass it unchanged as `{ cursor }`; do not derive it from `seq`. Resume a listing from the page's `nextCursor`. |
| `eventType` | One of `SESSION_EVENT_TYPES`, or an unknown string that passed through. `''` if the wire carried no type at all. |
| `payload` | The event body. Shape varies by type; use the helpers below rather than reaching in blind. |
| `runId` | The run this event belongs to. |
| `turn` | Turn number within the session. |
| `createdAt` | ISO timestamp. |

`SessionEvent` is camelCase while `SessionRecord` and `AgentRecord` next to it are
snake_case - that is the wire, not a typo, so do not "fix" `eventType` into `event_type`.
The default unified REST/SSE wire uses snake_case on both transports; the legacy SSE lane
uses camelCase. `normalizeEvent()` gives callers one SDK shape. See [Events](../build/events.md).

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

`environment_locked` is the one pre-flight check on this record worth reading. It flips to
`true` the first time a sandbox is created, and from then on every attempt to change the
agent's Environment is `409 environment_locked` - stopping the agent does not clear it.
While that first sandbox is still being created, an Environment change returns
`409 agent_lifecycle_operation_in_progress`; retry it after the create ends.
`environment_locked_at` is when it flipped. `resolved_environment` is the Environment version
the agent is actually pinned to; its `networking` defaults to `{ type: 'unrestricted' }` when
the Environment declares none.

One interface, two response shapes:

| | create receipt (`createAgent`) | read projection (`getAgent`, `updateAgent`) |
|---|---|---|
| version | `config_version` (top level) | `status.config_version` |
| name | not present | `declared.name` |
| lifecycle state | not present | `status.desired_state` |
| `declared` | absent | present |
| `status` | absent | present |

`config_version` is marked optional for exactly this reason. Read it as
`agent.status?.config_version ?? agent.config_version`.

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

::: info Gate API readiness on `desired_state`
`desired_state` is the one that gates the API: `running` is the precondition for
`createSession()` and `postEvents()`, and anything else is `409 agent_not_running`.

`desired_state` is `running` only when both `agent_desired_state` (the Agent's own run state)
and `computer_desired_state` (the Computer that hosts it) are `running`.

`actual_state` is derived from `desired_state`, not observed readiness: `active` when running,
`stopped` when stopped, `deleting` during deletion. It does not report channel health.
`running` is not a member of this enum, so poll `status.desired_state`. See
[Agents](../build/agents.md#agent-lifecycle).
:::

`channels` is a compatibility field: `expected` and `connected` are always `0`, and
`degraded_since` is always `null`.

`config_version` here is the authoritative version on the read path.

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

The configuration you send to `createAgent()`. `name` is the only required field. `mcp`
declares remote MCP servers. `custom_tools` declares work that your application executes
while a run waits. `system_prompt` pins a template
version (omitted on create means "the platform version active right now", pinned from then
on; replace-on-write on PUT like `tool_policy`), and `outcome` is the agent-level default
gate for unattended cron fires.

`userTimezone` is a named IANA timezone used in prompt context and message timestamps. It does
not set Schedule timezone. `include_global_skills` defaults to `true`; set it to `false` to
disable automatic global Skills without removing explicitly installed Skills. An empty
`skills` array also turns them off. Each `skills` entry stays on the version resolved at
creation, and an entry with `name` makes the list the Agent's exact Skill set; see
[Choose Skills at creation](../build/skills.md#choose-skills-at-creation).

Omitting `model` pins the platform default active at creation time. Defaults can change, so
call `listModels()` and set `primary` explicitly when provisioning must be deterministic.

**`AgentResource` is closed.** It carries no index signature, so one extra key is a
TypeScript error rather than a field that reaches the server. A field a newer server accepts
has to reach it through `updateAgent(agentId, sections)`, which is typed
`Record<string, unknown>` and checks nothing.

`skills` at create time works but is echoed by no read surface - confirm the install with
`listAgentSkills()`, not the create receipt. See
[Agents](../build/agents.md) for the field-by-field notes.

### `ThinkingLevel`, `AgentModelUpdate`, and `AgentUpdate`

```ts
type ThinkingLevel = 'off' | 'low' | 'medium' | 'high' | 'max'
type AgentModelUpdate = Partial<NonNullable<AgentResource['model']>>
type AgentUpdate = { model?: AgentModelUpdate; [section: string]: unknown }

const change = { model: { thinking: 'high' } } satisfies AgentUpdate
const clear = { model: { thinking: null } } satisfies AgentUpdate
await client.updateAgent(agentId, change)
await client.updateAgent(agentId, clear)
```

`updateAgent()` continues to accept `Record<string, unknown>`. `AgentUpdate` provides opt-in
checking with an annotation or `satisfies`, including partial `model` updates without
`primary`. `null` clears the Agent's declared thinking level; omitting it preserves the value.
`ModelInfo.thinking` is optional in the response type. `SchedulePayload.thinking` uses
`ThinkingLevel | null` and applies only to `agentTurn`; clearing it makes the Schedule follow
the Agent again. See [Agent thinking](../build/agents.md#set-the-thinking-level) and
[Schedule overrides](../build/schedules.md#override-the-thinking-level).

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

Omitted `exposure` defaults to `deferred`: tools stay behind `tool_search` / `tool_describe`
until loaded. `direct` declares them on the first model request. There is no `auto` value, and
a loaded deferred tool remains available on later turns in the same Session. Public API keys
cannot populate `credential`. A server that needs a credential declares
`auth: { type: 'vault' }` and gets it from the Vault you attach when you create each Session
(beta): each user's own Vault, or one Vault that every Session shares. Otherwise the server must
accept unauthenticated requests. See [MCP servers](../build/mcp.md) and [Vault](../build/vault.md).

Both context switches default to `false`. `meta` adds
`_meta["ai.zooclaw/context"]` and `headers` adds `x-zooclaw-*` headers during tool execution;
catalog discovery receives neither. Context carries agent/session/computer identifiers and
optional run/turn/config/actor fields. Treat it as context, not authentication.

`permission` is the server default. `tools` overrides exact native tool names, accepts no
wildcards, and is capped at 64 entries. Omission preserves the default-allow behavior. See
[Permission policies](../build/permissions.md) for precedence and approval handling.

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

Enabling `permission_admin_enabled` on add, update or guided setup is only a request; read this
projection to determine whether scope sync is applied, degraded, retrying, or waiting for an
administrator.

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

`scope` describes visibility, not permission to edit registry content. Platform keys can assign existing visible global, organization, Project, and personal Skills to their Agents. Registry writes require the key-specific write scope and deployment support described above. Preserve unknown scope values; see [Skills](../build/skills.md).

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

`history` is present only when the read asked for `history: true`; it holds the most recent
`limit` rows, in ascending `seq` order.

The fields vary by response surface: `createSession()` returns `status: "running"` and no
`run_status`; `getSession()` returns `status: null` alongside
`run_status`; `listSessions()` rows carry `run_status` and omit `status`. The legacy `status`
field may differ across deployments and is not the run outcome. Use `run_status` for the latest
run state.
`isolation` is recorded at creation and never changes: `shared` when omitted without Vault fields, which shares the
Agent's `/workspace`, or `session`, which gives the Session its own. The create receipt,
`getSession()`, and both list lanes carry it, along with `skill_config_version` when the Session takes its Skills from a recorded
configuration version. `queue` is present only on `getSession()`: `effective_mode` is
`selected_mode` when set, otherwise `default_mode` from the Agent configuration. These are
response fields; see [Read a session](../build/session-operations.md#read-a-session).
`deleted` is present on deletion tombstones returned by `listSessionPage()` with
`includeDeleted: true`; a tombstone is not a readable Session resource.
`session_key` is channel-qualified: sessions you create through
the API are `api:<session_id>`. `channel` is `api` for sessions you create and `cron` for ones
a schedule fired.

### `SessionListPageOptions` and `SessionListPage`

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

`includeDeleted` adds deleted Session tombstones and changes the cursor scope. Keep it and all
other filters unchanged while continuing from a cursor. When requested, the response confirms
the mode with `includes_deleted: true`.

### `SessionHistoryEntry`

```ts
interface SessionHistoryEntry {
  seq: number
  entry_type: string
  entry: Record<string, unknown>
  created_at?: string
}
```

One transcript row. This is the **at-rest transcript, not the event log**: conversation text
lives under `entry.message` as `{ role, content }` for `entry_type: 'message'`. Other
`entry_type` values exist (session anchors, compaction markers, model changes); filter for
`message` and skip the rest.

Use it to recover an answer whose events you missed; use `listEvents` when you want the event
stream.

### `OutboundEvent`

```ts
interface OutboundEvent {
  type: string
  content?: unknown
  actor?: { ref: string; token?: never }
  [k: string]: unknown
}
```

A write-side event. `type` is one of `user.message`, `user.interrupt`,
`user.tool_confirmation`, `user.custom_tool_result`, or `system.message`. The index signature carries the per-type
fields: `content` for `user.message`, `text` for `system.message`.

`type` is typed as `string`, so a typo compiles. The server rejects it.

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

`model` is the stable alias to submit as `resource.model.primary`. `family` is display
metadata; `api` is the protocol face (`anthropic-messages`, `openai-completions`, or
`openai-responses`). `selectable: false` means the alias cannot be selected for a new Agent or
config, even if the row remains visible for existing references. The lifecycle timestamps,
status, replacement alias, revision, and default categories describe that transition. Preserve
unknown future values.

### `Ownership`

```ts
interface Ownership {
  owner_uid: string
  org_id: string
  project_id?: string | null
  visibility?: 'private' | 'project'
}
```

Ownership identifies the resource owner and organization; it does not grant access. Omit it
on `createAgent()`. Read the effective values from `created.ownership` when needed.

The TypeScript `createEnvironment()` signature requires an `ownership` argument. This signature does not make Environment management available with a Platform key: the root `/environments` routes return 404. Use the managed default sandbox; see [Environments](../build/environments.md).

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

The decoded form of an `agent.tool` event, returned by `toolCall()`.

One tool call produces a sequence of events sharing a `toolCallId`, one per phase: `start`
carries `args`, `end` carries `isError` and `resultPreview`, and `blocked` is a terminal
block before execution; no `end` follows that call. Reasons include policy denial, approval
denial/timeout/cancellation, or interruption. Read the raw event payload's `deniedReason`. Approval waiting uses
`agent.approval` / `requested`, not `blocked`. Pair events by `toolCallId` - they are **not
adjacent** in the stream when calls run concurrently. A tool error does not necessarily fail the run. The model may recover and finish with `succeeded`, but `isError: true` does not guarantee that outcome. Check the final run status and termination. See
[Events](../build/events.md).

### Config types

`ZooworkConfig`, `ZooworkAuth`, and `ZooworkClient` are covered under
[`createZooworkClient`](#createzooworkclient-config). `ZooworkClient` is exported as a type so
you can pass a client into your own helpers:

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

Thrown by every method on a non-2xx response. Match on `error.type`, never on the message.
`code` is the top-level `code` of the error body. On a body that also has `error.type`, such as
a Vault binding error on a Session route, `type` holds `error.type` and `code` holds the dotted
code. See [Errors and retries](./errors.md) for the full treatment.

## Event helpers

Pure functions over a `SessionEvent`. None of them touch the network.

| Helper | Signature | Returns |
|---|---|---|
| `isRunFinished` | `(e: SessionEvent) => boolean` | `true` for `run.finished`. |
| `runOutcome` | `(e: SessionEvent) => 'succeeded' \| 'failed' \| 'aborted' \| undefined` | The run's outcome, or `undefined` for any other event. |
| `assistantText` | `(e: SessionEvent) => string` | Assistant text for `agent.assistant`; `''` for every other type. |
| `thinkingText` | `(e: SessionEvent) => string` | Reasoning text for `agent.thinking`; `''` for every other type. |
| `toolCall` | `(e: SessionEvent) => ToolCall \| undefined` | Decoded tool activity for `agent.tool`; `undefined` otherwise. |
| `messageText` | `(message: unknown) => string` | Text of one `{ role, content }` message. |
| `normalizeEvent` | `(raw: unknown, sseId?: string) => SessionEvent` | Absorbs either wire shape into a `SessionEvent`. |

Because the text helpers return `''` for non-matching types, you can accumulate
unconditionally. See [Events](../build/events.md).

### `messageText(message)`

Assistant text lives at `payload.message.content[]`, and `content` is normally an array of
blocks where **only `{ type: 'text', text }` blocks carry text** - thinking and tool-call
blocks do not, and one message may hold several text blocks. A plain string is accepted too,
which is how write-side `user.message` content comes back.

`messageText` handles both, which makes it the right tool for transcript rows as well as
events:

```ts
import { messageText } from '@zoowork-ai/sdk'

const s = await client.getSession(agentId, sessionId, { history: true })
for (const row of s.history ?? []) {
  if (row.entry_type === 'message') console.log(messageText(row.entry.message))
}
```

`assistantText(e)` is `messageText(e.payload.message)` guarded by the event type.

### `normalizeEvent(raw, sseId?)`

```ts
function normalizeEvent(raw: unknown, sseId?: string): SessionEvent
```

Accepts either wire shape and never throws. `sseId` is the SSE `id:` line; only a numeric legacy ID can be a `seq`
fallback when the JSON body does not carry one. The SDK calls it for you in `listEvents` and
`streamEvents`; call it directly only when you are parsing the wire yourself.

Unknown event types pass through unchanged rather than throwing, because the API may add
types within a version.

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

The full read-side vocabulary: 20 types. `SessionEvent.eventType` is
`SessionEventType | string`, so an unknown type from a newer server still type-checks and
still reaches you.

Use the array to validate or to build filters:

```ts
import { SESSION_EVENT_TYPES, type SessionEventType } from '@zoowork-ai/sdk'

const known = new Set<string>(SESSION_EVENT_TYPES)
if (!known.has(ev.eventType)) console.warn('unknown event type', ev.eventType)
```

`run.finished` is the end of a turn, with `payload.status` of `succeeded`, `failed`, or
`aborted`. `chat.delta` never reaches you from `streamEvents` - those frames are skipped.

## `parseSSE`

```ts
function parseSSE(body: ReadableStream<Uint8Array>): AsyncGenerator<SSEMessage>

interface SSEMessage {
  event: string
  id?: string
  data: unknown
}
```

The raw SSE line parser, exported for advanced use. `streamEvents()` already uses it, and you
do not need it for normal work.

It yields one `SSEMessage` per frame: `event` is the SSE event name (defaulting to
`message`), `id` is the `id:` line - an opaque resume cursor on the unified stream, not `seq` - and `data`
is the JSON-parsed body, falling back to the raw string when the payload is not JSON.

Reach for it when you are calling the stream endpoint yourself, for instance to see the
`event_delta` preview frames that `streamEvents()` deliberately skips:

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

Dropping the `id:` line would freeze your resume cursor, which is why the parser surfaces it.

## Webhook helpers

Receiving helpers verify and parse incoming deliveries; they are not webhook endpoint-management methods. Use [Webhooks](../build/webhooks.md) for registration and delivery management.

| Helper | Behavior |
|---|---|
| `await verifyWebhookSignature(input)` | Verifies raw-body signature and timestamp; returns `{eventId, timestamp}`. |
| `await unwrapWebhook(input)` | Verifies the signature and parses a `WebhookEvent` envelope. |
| `isKnownWebhookEventType(type)` | Narrows a type against the SDK's known event names. |
| `knownWebhookEvent(event)` | Returns the same event with a known-type cast, or `undefined`; it does not validate every `data` field. |
| `await signWebhook({eventId, timestamp, body, secret})` | Constructs signature headers for offline receiver tests; it does not send or publish a platform event. |

Verification input includes `headers`, the unchanged `rawBody` (`Uint8Array` or string), and optional `secret`, `now`, `toleranceSeconds`, and `maxBodyBytes`. Omitted `secret` reads `ZOOWORK_WEBHOOK_SECRET`; an explicit secret can be one string or a readonly array for rotation. `now` is **milliseconds**; signed and returned timestamps are Unix **seconds**. Defaults are a 300-second tolerance and a 16-KiB body limit.

Do not parse or reserialize JSON before verification. `unwrapWebhook` checks the base envelope but preserves unknown event types and data fields; your handler still validates event-specific data. It does not check that the body `id` matches `webhook-id`. Deduplicate using the verified delivery ID and validate any equality required by your application. Verification failures throw `ZooworkWebhookError`. The SDK's known event constants are parser vocabulary, not a deployment availability guarantee.

## Vault (beta) {#vault-beta}

::: warning Beta
The Vault methods, `isolation` on `createSession`, and the helpers below need SDK 0.15.0 or
later. Vault also needs a Platform API key. With another kind of key, the Vault methods reject with `VaultBetaUnavailableError` (server code
`404 service_api.not_found`), and `createSession` with Vault fields rejects with it too
(`400 vault.session_fields_unavailable`). Fields and behavior may change before general
availability. See [Vault](../build/vault.md) for the workflow.
:::

`ZooworkClient` includes these methods (the `VaultApi` interface):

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

`VaultWriteOptions` is `{ idempotencyKey: string }`, sent as `Idempotency-Key`.
`VaultRevisionWriteOptions` adds `revision: number`, sent as `If-Match`.
`validateVaultCredential` sends neither. The option objects carry only these two headers; the
SDK offers no way to set other headers on Vault calls. The methods never retry.

| Method | Notes |
|---|---|
| `createVault` | `201`. `input` is `{ scope: 'org', name, metadata? }` or `{ scope: 'project', project_id, name, metadata? }`. A named Project key creates project Vaults for its own `proj_…` ID; a Default Project key creates org Vaults. |
| `listVaults` | The Vaults of your key's scope. Options: `cursor`, `limit` (1–100), `status` (`active` or `archived`), `scope`. |
| `updateVault` | Changes `name`, `metadata`, or both. Omit what you keep; never send `null`. |
| `archiveVault` / `archiveVaultCredential` | Stops new use. Sessions that use it are refused at their next MCP call. Cannot be undone. |
| `deleteVault` / `deleteVaultCredential` | `204`, and `204` again on a retry. Later reads answer `404 vault.not_found`. |
| `createVaultCredential` | `201`. `auth` is one of `static_bearer`, `static_headers`, or `mcp_oauth` with `refresh_owner: 'external'` or `'engine'` (with `refresh`). |
| `updateVaultCredential` | Renames, rotates the secret, or both. `auth` is `{ headers }` or `{ access_token, expires_at?, refresh_owner?, refresh? }`; send `expires_at` when rotating an `mcp_oauth` token. |
| `getVaultCredential` | Includes `health`; read it with `vaultCredentialHealthState`. |
| `validateVaultCredential` | Probes the MCP server; stores nothing. |
| `revokeSessionVaultBinding` | `revision` is the `vault_binding.revision` from `createSession`. Its `404 service_api.not_found` can also mean an unknown Agent or Session, so it rejects with a plain `ZooworkError` rather than `VaultBetaUnavailableError`. |
| `createVaultOffboarding` | `202`. Revokes 1–100 listed Sessions in the background. Poll `getVaultOffboarding` until `status` is not `in_progress`; a Session in `not_found` is not revoked. |

### `createSession` with Vault fields

```ts
createSession(agentId: string, input: SessionCreateInput & SessionVaultFields, idempotencyKey: string): Promise<SessionRecord>
```

`SessionVaultFields` is:

```ts
interface SessionVaultFields {
  isolation: 'shared' | 'session'
  vault_ids: [string, ...string[]]
  credential_bindings?: { server_name: string; credential_id: string }[]
  external_user_ref?: string
  vault_binding_options?: { expires_at?: string | null; allow_delegate?: false; allow_unattended?: false }
}
```

With these fields the types require `isolation` and the idempotency key, but they do not
guarantee the request is accepted. The server refuses `idle_compaction`, `config_version`,
`skill_config_version`, and a `runtime_mode` other than `'active'` when `vault_ids` is non-empty,
with `400 invalid_request`, although `SessionCreateInput` allows `idle_compaction` and
`runtime_mode`. Do not pass a Vault field as `null` or `[]`; any Vault field makes the request a
Vault request. The receipt has
`project_id`, `vault_ids`, and `vault_binding` (`VaultBinding`).

### Records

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

Records never carry a secret. Each record type also accepts unknown fields. `VaultPage` and
`VaultCredentialPage` are `{ data, next_cursor, has_more }`. `VaultCredentialValidation` is
`{ status, stage, http_status, error_code, retryable, validated_at, request_id }`.
`VaultOffboarding` is `{ id, status, external_user_ref, actor_ref, correlation_id, created_at,
updated_at, completed_at, counts, sessions }`, and each entry of `sessions` has `agent_id`,
`session_id`, `revision`, `state`, `attempts`, `last_code`, `next_attempt_at`, `vault_ids`,
`revoked_revision`, and `attempt_log`.

### Helpers and errors

| Export | What it does |
|---|---|
| `VaultBetaUnavailableError` | A `ZooworkError` subclass thrown when Vault is not available to the client. `type` and `code` keep the server code; the message adds a hint. |
| `isVaultBetaUnavailable(error)` | `true` for a `VaultBetaUnavailableError`, or any `ZooworkError` whose `code` or `type` is `vault.session_fields_unavailable`. |
| `vaultSessionErrorCode(error)` | Returns `'vault.binding_revoked'`, `'vault.binding_expired'`, or `'vault.profile_restricted'` for a Session error caused by the Vault binding, under either spelling; otherwise `undefined`. |
| `VAULT_SESSION_ERROR_CODES` | Maps the runtime codes (`vault_binding_revoked`, …) to the dotted codes. |
| `vaultCredentialHealthState(credential)` | The credential's health state, `unknown` for a state the SDK does not know, or `null` when there is none. Only `ok` is healthy. |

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

## Complete export list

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

`DEFAULT_BASE_URL` is the
public gateway base that `ZOOWORK_BASE_URL` and the `baseUrl` option override; it is exported
so you can compare against it or build a URL by hand.

That is the entire public surface. Session metadata is set when you call `createSession()`;
`PATCH /agents/{id}/sessions/{sid}` returns `405`.

## Share and install Agents {#agent-sharing}

Use Project API keys. See [Share and install Agents](../build/agent-sharing.md) for
publication and installation preconditions and the recipient update flow.

| Method | Returns | What it does |
|---|---|---|
| `publishBuild(agentId, { revision_id, expected_shared_revision_id })` | `Promise<PublishedBuild>` | Publishes the active Build revision. |
| `createShareLink(agentId, idempotencyKey)` | `Promise<ShareLinkCreated>` | Creates a link and returns the token on initial creation. |
| `listShareLinks(agentId)` | `Promise<ShareLink[]>` | Lists link IDs and revocation times. |
| `revokeShareLink(agentId, shareId)` | `Promise<void>` | Revokes the link. |
| `previewInstall(token)` | `Promise<AgentInstallPreview>` | Reads the current published revision before installation. |
| `installSharedAgent(token, expectedSourceRevisionId, idempotencyKey)` | `Promise<InstalledAgent>` | Installs a read-only copy in the recipient Project. |
| `listInstalledAgents(input?)` | `Promise<InstalledAgentPage>` | Pages through copies, optionally filtering for available updates. |
| `updateInstalledAgent(agentId, input, idempotencyKey)` | `Promise<InstalledAgentUpdateStatus>` | Applies an approved source revision to the copy. |
| `getUpdateStatus(agentId)` | `Promise<InstalledAgentUpdateStatus>` | Reads update status for the installed Agent. |

## Agent Apps {#agent-apps}

Use `client.apps` on your backend with a Project API key. Apps must be enabled for
the organization. See [Build and embed Agent Apps](../build/agent-apps.md) for viewer
roles, iframe origins, and session lifetimes.

| Method | Returns | What it does |
|---|---|---|
| `apps.list(options?)` | `Promise<AppPage<AppRecord>>` | Lists apps in the Project. |
| `apps.get(appId)` | `Promise<AppRecord>` | Reads app status and the live version. |
| `apps.versions(appId, options?)` | `Promise<AppPage<AppVersion>>` | Lists the app's versions. |
| `apps.goLive(appId, version, idempotencyKey)` | `Promise<AppRecord>` | Makes a version live. |
| `apps.previewSessions.create(appId, input, idempotencyKey)` | `Promise<AppSessionLink>` | Creates a preview session. |
| `apps.viewerSessions.create(appId, input, idempotencyKey)` | `Promise<AppSessionLink>` | Issues an embed URL for a viewer or contributor. |
| `apps.viewerSessions.revoke(appId, sessionId, idempotencyKey)` | `Promise<AppAcknowledgement>` | Revokes a viewer or preview session. |
| `apps.data.get(appId, collection, documentId)` | `Promise<AppDocument>` | Reads a document in an app collection. |

## Next

- [Errors and retries](./errors.md) - the `ZooworkError.type` values worth branching on.
- [Agents](../build/agents.md) - create, start, update, and the two response shapes.
- [Sessions](../build/sessions.md) - drive a turn, page the event log, read the transcript.

## Developer API methods

Database viewer methods in the package are unavailable in production and are omitted here.
Use the Agent's `agent_db` tool through a Session; see [Agent Database](../build/data-storage.md).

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

| Method | Notes |
|---|---|
| `getUsage` | Each option is sent as the query parameter of the same name in snake_case. Usage stays within the current key scope. `totals`, each group and each record report spend as `amount`, a USD decimal string; `credits` is deprecated. Keep the returned `snapshot` and `cursor` with the same filters when continuing. See [Usage](./usage.md). |
| `getBalance` | The Organization balance shared by every Project; needs a Platform key. `available_amount` is a USD decimal string with two places. |
| `getRunOutput` | One run's output in a Session. Pass a returned cursor back to continue. |
| `getApproval` / `getCustomToolCall` | One record, terminal as well as pending. |
| `listApprovalPage` / `listCustomToolCallPage` | One cursor page as the API sends it, with `next_cursor` and `has_more`. Keep the same filters when you pass `next_cursor` back as `cursor`. |
| `listAgentWebhooks` | Endpoint rows are in `webhooks`. |
| `createAgentWebhook` | Store a non-null `signing_secret` securely; an idempotent replay can return `null`. |
| `updateAgentWebhook` / `deleteAgentWebhook` | Sent as `POST .../update` and `POST .../delete`. |
| `rotateAgentWebhookSecret` | `revoke_previous_after` is `86400` to keep the previous secret for 24 hours, or `0` to revoke it at once. |
| `testAgentWebhook` | A `202` receipt acknowledges queuing, not delivery. Pass its `receipt_id` as `listAgentWebhookDeliveries(agentId, webhookId, { receiptId })` to read only that test's delivery. |
| `getAgentWebhookEvent` | One event within the authorized scope; it is not nested under an endpoint. |
| `redeliverAgentWebhookDelivery` / `redeliverAgentWebhookDeliveries` | Queue another delivery of existing events; they do not rerun the Agent. |

Create, secret rotation, test and redelivery need a stable idempotency key. Responses preserve
unknown fields. Action pages retain pagination; the original array methods retain their return
shapes. MCP tool overrides accept `requireConfirmation?: boolean`. See
[Webhooks](../build/webhooks.md) for the receiver and management flow.
