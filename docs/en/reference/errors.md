---
description: Handle ZooworkError, choose safe retries, and use idempotency correctly.
---

# Errors and retries

Every SDK method throws a `ZooworkError` when the API answers with a non-2xx status. This
page is what to catch, what to branch on, and what is safe to send twice.

## `ZooworkError`

```ts
class ZooworkError extends Error {
  name: 'ZooworkError'
  status: number
  message: string
  type?: string
}
```

| Field | Type | Notes |
|---|---|---|
| `status` | `number` | The HTTP status. Always set. |
| `message` | `string` | Human text lifted from the response body, or `HTTP <status>` when the body carried none. **For humans and logs only.** |
| `type` | `string \| undefined` | The machine-readable code from the error envelope. **This is the field to branch on** - when it is there. |
| `code` | `string \| undefined` | TypeScript SDK 0.15.0+ and Python SDK 0.10.0+. The top-level `code` of the error body, read from the whole body. Where the body also has `error.type`, `type` holds that one; see [Vault errors](#vault-errors). |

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

`ZooworkError` is a real class, so `instanceof` works. Narrow with it before you read
`.status` or `.type` - a network failure, a DNS error, or an aborted request surfaces as the
runtime's own `TypeError` or `AbortError`, not as a `ZooworkError`. The one exception is
`waitUntilRunning()`, which synthesizes its own locally: a budget that runs out is
`ZooworkError` `408` / `'timeout'`, and an aborted wait is `0` / `'aborted'`. The server sends
neither, and neither leaks a `DOMException` from the abort underneath.

## Match on `error.type`, never parse messages

Message text is not part of the contract. It is written for a person reading a log, it
differs between the API and the gateway, and it can change without notice.

```ts
// Wrong. Breaks the first time someone rewords the string.
if (e.message.includes('not running')) await client.startAgent(agentId)

// Right.
if (e instanceof ZooworkError && e.type === 'agent_not_running') await client.startAgent(agentId)
```

The one qualification, which the next section is about: `type` is not always present.

## Two error envelopes

Your requests pass through a gateway that authenticates your key and scopes you to your
organization, then reach the API. **Both can produce an error, and they produce it in their
own envelope.**

**Runtime responses below 500 are relayed; runtime 5xx failures are normalized.** A runtime 5xx becomes gateway HTTP 502 with code `agent.runtime_error`. Authentication and scope checks can also fail before forwarding. A common runtime envelope for a 409 is:

```json
{ "error": { "type": "agent_not_running", "message": "agent is not running" } }
```

**The gateway emits its own envelope for authentication and tenancy failures** - the checks
it runs before forwarding. An invalid API key returns `401 platform.api_key_invalid`. A missing or unsupported Bearer credential can return `401 service_token.required`.

The API side is itself two families, not one. Sessions and schedules answer
`{ error: { type, message } }` with a bare code (`agent_not_running`, `session_archived`); the
agents family answers `{ code, detail }` with a dotted one (`service_api.not_found`). Both land
on `ZooworkError`, and the codes are kept verbatim - the SDK does not invent a shared
vocabulary for them - so read the `not_found` row below before you compare a type with `===`.

A third source answers before either of them: the network edge in front of the API. It
rejects Python's built-in `urllib` default User-Agent (`Python-urllib/3.x`) with `403` and the
plain-text body `error code: 1010`, before your key is checked. This is not an API-key error.
The SDKs, curl, `requests`, `httpx`, and Node `fetch` are not affected. If you call the API
with `urllib`, set an explicit `User-Agent` header.

::: warning `type` can be `undefined`
Two cases leave you with no type at all:

1. Any non-JSON error body - an HTML error page from an intermediary, an empty body, a proxy
   timeout. The SDK keeps a clean `HTTP <status>` message and no type.
2. **A non-JSON SSE connection error.** `streamEvents()` shares HTTP error parsing and retains a type from a recognized JSON error envelope. Non-JSON failures can have no type, and transport interruptions can raise runtime errors. Optional `requestId`, `contentType`, `bodySnippet`, `cfRay`, and `retryable` provide diagnostics; they are not guaranteed on every response.

So branch on `status` as well as `type`, and always have a `status`-only fallback.
:::

```ts
if (e instanceof ZooworkError) {
  if (e.type === 'agent_not_running') { /* specific */ }
  else if (e.status === 401)          { /* auth, whichever envelope produced it */ }
  else if (e.status === 404)          { /* missing or not yours */ }
  else                                { throw e }
}
```

One more oddity worth knowing: a `ZooworkError` can carry a **2xx** status. If a successful
response arrives with a body that is not valid JSON, the SDK throws
`ZooworkError(res.status, 'non-JSON response: <path>')`. Do not assume `status >= 400` inside
your catch block.

## Common error types

| `type` | HTTP | Cause | What to do |
|---|---:|---|---|
| `agent_not_running` | 409 | `createSession()` or `postEvents()` on an agent whose `status.desired_state` is not `running`. A newly created agent is stopped, and so is one you stopped yourself. | Call `startAgent()`, poll `status.desired_state` until it reads `running`, then retry. Never poll `actual_state`. |
| `active_config_changed` | 409 | `expected_config_version` on an Agent update no longer matches the current version; no configuration is changed. | Re-read the Agent and recompute the intended change before retrying with its new version. |
| `model_not_selectable` | 409 | A create or update selects a model catalog row that remains visible for existing references but no longer accepts new selection. | Refresh `listModels()`, choose a row whose `selectable` is not `false`, and use `expired_fallback_to` when the catalog supplies one. Do not retry the same alias unchanged. |
| `not_found` / `service_api.not_found` | 404 | Unknown or deleted Agent or Session ID, or a resource outside the key's organization, Project, or owner scope. The Agent routes use `service_api.not_found`; Session and Schedule routes can use `not_found`. | Match both spellings or use `status === 404`. A 404 does not prove deletion. Keep a record of the IDs you create and use the key for their scope. |
| `idempotency_conflict` | 409 | The same `Idempotency-Key` was replayed on `createAgent()` with a **different** body. Same key plus same body is a replay and returns the first result. | Use a new key, or send the original body. Derive keys from something stable in your own system. |
| `invalid_request` | 400 | A malformed or rejected request body: a read missing its selector, a skill version pinned to a version that is not ready, a `tool_policy` the runtime cannot parse, a schedule with an unknown `tz` or an expression the scheduler cannot parse. | Fix the request. Retrying unchanged fails identically. |
| *(may be absent)* | 404 | `putAgentSkill()` with an unknown Skill ID or one outside the key's visible scopes. | Branch on `status === 404` because this response may omit `type`. Check the Skill's visibility; see [Skills](../build/skills.md). |

### More 400s

`updateAgent()` answers **400** when the body names `skills`, `credentials`, or any
unknown field. Skills go through `putAgentSkill()`; credentials are not configured through
`updateAgent()`.

Every write that renders the Agent configuration - creation, `updateAgent()`,
`putAgentSkill()`, and `deleteAgentSkill()` - answers **400** `invalid_request` when
`tool_policy.rules`, `afterRules`, `loopDetection`, or `asyncCompletion` cannot be parsed, and
saves no new `config_version`. The message names the field path and the reason, for example
`tool_policy.rules must be an array with at most 64 entries`. Send a corrected `tool_policy` with
`updateAgent()`; see [Tools](../build/tools.md#restore-the-default-tool-surface) for the checks.

Two create-time rejections carry their own narrower type rather than `invalid_request`:
`invalid_persona_doc_name` for a `persona.docs` entry named `MEMORY.md` or anything under the
reserved `memory/` namespace, and `sandbox_template_deprecated` for a `sandbox.template`
field. Operationally they are the same as any other 400: fix the body, do not retry.

These two errors are both HTTP 400. Use the narrower `type` when present and keep a
status-based fallback.

`postEvents()` answers **400** for any event outside the five accepted types - see
[Events](../build/events.md). The response may omit `error.type`, so branch on `status === 400`
for `postEvents()` failures, and treat them as programming errors rather than transient ones:
your event shape is wrong and a retry will not change that.

### Other error types

Use these values when `type` is present, while retaining the HTTP-status fallback described
above.

| `type` | HTTP | Meaning |
|---|---:|---|
| `forbidden` | 403 | A recognized credential used on the wrong surface, or a policy reject after authentication. |
| `conflict` | 409 | Generic state conflict; re-read the resource. |
| `database_conflict` | 409 | The request lost a database lock conflict with a concurrent request, and its transaction was rolled back. Earlier steps of the request may already be applied. Re-read the resource state, then decide whether to retry. |
| `agent_lifecycle_operation_in_progress` | 409 | Another lifecycle operation on the Agent is still running. An `updateAgent()` that changes the Environment while the Agent's first sandbox is being created gets this. Retry after the operation ends. |
| `platform_credentials_required` | 409 | An agent start attempted before its platform credentials exist. The gateway seeds these for you. |
| `runtime_credential_unavailable` | 409 | `startAgent()` found no active runtime credential for the Agent, for example after it was revoked. Retrying the same start does not fix it; create a replacement Agent or contact ZooWork support. |
| `payload_too_large` | 413 | Body or skill payload over the limit. |
| `quota_exceeded` | 429 | Rate or quantity limit. |
| `internal_error` | 500 | Server-side failure. Back off and retry reads; reconcile writes first. |
| `agent.runtime_error` | 502 | A runtime dependency returned a server failure. Retry reads with backoff; reconcile writes before retrying. |

## Platform and Usage errors

Match the HTTP status as well as the code. A runtime-credential or billing prerequisite is not fixed by retrying an unchanged request.

| Code | HTTP | What to do |
|---|---:|---|
| `service_token.required` | 401 | Supply a supported Bearer credential. |
| `platform.api_key_invalid` | 401 | Check the secret, revocation, organization, Project, and owner state. |
| `platform.authentication_unavailable` | 503 | Retry later; an authentication dependency is unavailable. |
| `platform.key_credentials_not_bound` | 409 on Agent creation | Ask the organization owner to sign in to Platform, create a replacement key, and update the application. See [Authentication](../get-started/authentication.md#replace-or-revoke-a-key). |
| `platform.billing_not_ready` | 409 | Sign in to Platform and wait for organization billing setup to complete. If it fails, select **Retry billing setup**. This code alone does not mean the balance is insufficient. |
| `platform.runtime_credentials_unavailable` | 503 | A runtime-credential dependency is unavailable, or another request from the same organization is reading the organization's runtime credentials at the same moment. Parallel `createAgent()` calls in one organization trigger this, even with different keys or Projects. No Agent is created. Create Agents one at a time per organization, and retry with backoff using the same `Idempotency-Key` and body. |
| `platform.billing_account_conflict` | 409 | The organization's billing account needs reconciliation. Contact ZooWork support; retrying will not fix it. |
| `platform.billing_unavailable` | 502 | Retry the balance read later with backoff; do not treat it as a zero balance. |
| `balance.access_denied` | 403 | The key's organization or owner is no longer active. |
| `platform.billing_storage_unavailable` | 503 | Retry the Usage or balance read later with backoff. |
| `usage.access_denied` | 403 | Query only within the key's Usage scope. |
| `usage.snapshot_expired` | 409 | Start a fresh Usage query. |
| `usage.invalid_query` | 400 | Fix semantic query errors, such as an invalid timezone. |
| *(may be absent)* | 422 | Usage query validation can return a `detail` array without a business error type, for example an unsupported range or out-of-bounds page size. Fix the parameters; do not retry unchanged. |
| `usage.busy` | 429 | Retry the read with backoff. |
| `usage.unavailable` | 503 | Retry later; do not interpret an incomplete response as zero usage. |

See [Authentication](../get-started/authentication.md) and [Usage and balance](./usage.md). Diagnostic request IDs are optional; the public gateway does not guarantee an Engine request-ID header on every response.

## Channel errors {#channel-errors}

These codes come from the [channel](../build/channels.md) routes, which are deprecated. `{platform}` is `feishu`,
`wecom`, or `weixin`.

| Code | HTTP | Cause | What to do |
|---|---:|---|---|
| `channel.account_invalid` | 400 | An `account` other than `default`, or a value that is not a valid account name. | Omit `account` or pass `default`. |
| `channel.weixin_setup_required` | 400 | `addChannel()` with `platform: 'weixin'`. | Use the QR setup flow. |
| `channel.dm_policy_invalid` / `channel.group_policy_invalid` | 400 | An unsupported policy value. | Use `open`, `allowlist`, or `disabled`. |
| `channel.pairing_unsupported` | 400 | `dm_policy: 'pairing'`. | Use another policy. |
| `channel.allowlist_unsupported` | 400 | WeChat setup with `dm_policy: 'allowlist'`. | Use `open` or `disabled`. |
| `channel.unsupported_setting` | 400 | An interaction setting the platform does not support, such as a group allowlist on Slack. | Check `interaction_settings.supports_*` before sending it. |
| `channel.settings_conflict` | 409 | `expected_config_version` no longer matches the connection's settings. | Read the connection again and retry with its current `config_version`. |
| `channel.dingtalk_dm_policy_unsupported` | 400 | A DingTalk policy other than `open` or `allowlist`, or `allowlist` without explicit sender IDs. | Use `open`, or `allowlist` with explicit `allow_from` IDs. |
| `channel.permission_admin_not_supported` | 400 | `permission_admin_enabled` on a platform other than Feishu. | Remove the field. |
| `channel.not_found` | 404 | `updateChannel()` on a platform the Agent is not connected to. | Connect the platform first. |
| `channel.{platform}_session_not_found` | 404 | A poll or cancel for a setup request that no longer exists or belongs to another Agent. | Start a new setup request. |
| `channel.conflict` | 409 | Setup on a platform the Agent is already connected to, or `addChannel()` with different credentials for an existing connection. | Remove the connection, then connect again. |
| `channel.{platform}_setup_in_progress` | 409 | A scan was confirmed and the connection is being saved, so the request cannot be restarted or cancelled. | Keep polling. |
| *(branch on status)* | 429 | Too many setup requests in a few seconds. | Wait, then retry. |

## Vault errors (beta) {#vault-errors}

These codes come from the [Vault](../build/vault.md) routes, from `createSession()` with Vault
fields, and from Session routes on a Session that has Vault credentials. Vault is in beta:
codes and behavior may change before general availability.

Vault routes answer `{ "code": "vault.…", "detail": … }`; `type` holds the same dotted code.
On Session routes, `vault.binding_revoked`, `vault.binding_expired`, and
`vault.profile_restricted` arrive as `{ "code": "vault.binding_revoked", "detail": …,
"error": { "type": "vault_binding_revoked", … } }`: `type` holds the runtime code and `code`
holds the dotted one. Match them with `vaultSessionErrorCode()` / `vault_session_error_code()`,
which accepts both spellings and returns the dotted code. `code` is set by TypeScript SDK
0.15.0+ and Python SDK 0.10.0+.

**Availability and access**

| Code | HTTP | Cause | What to do |
|---|---:|---|---|
| `service_api.not_found` | 404 | On a Vault route: the key is not a Platform API key. The SDK raises `VaultBetaUnavailableError`. On the revoke route it can also mean an unknown Agent or Session. | Use a Platform API key. |
| `vault.session_fields_unavailable` | 400 | `createSession()` with Vault fields and a key that is not a Platform API key. The SDK raises `VaultBetaUnavailableError`. | As above, or create the Session without Vault fields. |
| `vault.management_forbidden` | 403 | The key cannot manage Vaults of this scope: a named Project key reading or changing an org Vault, or any key listing or creating Vaults of the other scope. A Default Project key reading a project Vault by ID gets `404 vault.not_found` instead. | Use the key for that scope. |
| `vault.not_found` | 404 | Unknown Vault, credential, offboarding ledger, or binding, or one outside the key's scope. A read of a deleted resource also answers this; a retried delete answers `204` again. | Check the ID and key. |
| `vault.project_not_found` | 404 | `project_id` is not the key's own Project. | Send the `proj_…` ID of the key's Project. |
| `platform.project_rebuild_required` | 409 | The key's Project predates the project records Vault needs. | Contact ZooWork support. |

**Request errors: fix the request, do not retry unchanged**

| Code | HTTP | Cause |
|---|---:|---|
| `vault.invalid_request` | 400 | The body or query is invalid. `detail.errors` lists the field locations and reasons; it never echoes submitted values. |
| `vault.idempotency_key_required` / `vault.invalid_idempotency_key` | 400 | The write has no `Idempotency-Key`, or the key is not 1–256 characters without control characters or surrounding spaces. |
| `vault.revision_required` / `vault.invalid_revision` | 400 | Update, archive, delete, or revoke without a decimal `If-Match` revision. |
| `vault.project_required` | 400 | A project Vault without an explicit `project_id`. |
| `vault.unsupported_purpose` | 400 | A credential `purpose` other than `mcp`. |
| `vault.invalid_vault_request` | 400 | `credential_bindings`, `external_user_ref`, or `vault_binding_options` without a non-empty `vault_ids`. |
| `vault.isolation_required` | 400 | A Session create with Vault fields omitted `isolation`. Send `isolation: "session"` or `"shared"`. A retry that reuses the `Idempotency-Key` must also send it. |
| `vault.unsupported_binding_option` | 400 | `allow_delegate` or `allow_unattended` set to `true`. |
| `invalid_request` | 400 | With a non-empty `vault_ids`: a `runtime_mode` other than `active`, `config_version`, `skill_config_version`, `idle_compaction`, or a past `vault_binding_options.expires_at`. |
| `vault.binding_denied` | 403 | A `credential_bindings` entry names a server that is not a Vault server of the Agent, a credential outside the attached Vaults, or one whose URL does not match. |
| `vault.payload_too_large` | 413 | The request is too large. |

**Conflicts and state**

| Code | HTTP | Cause | What to do |
|---|---:|---|---|
| `vault.credential_missing` | 409 | A Vault server of the Agent has no matching credential in the attached Vaults. | Add a credential with the server's exact URL, or attach the right Vault. |
| `vault.credential_ambiguous` | 409 | Several credentials match one server. | Name one in `credential_bindings`. |
| `vault.idempotency_conflict` | 409 | The key was already used for a different request. | Use a new key for a new operation. |
| `vault.archived` / `vault.credential_archived` | 409 | The Vault or credential is archived. | Create a new one. |
| `vault.project_archived` | 409 | The Project is archived. | Use an active Project. |
| `vault.credential_limit` | 409 | The Vault already has 100 active credentials. | Archive or delete unused credentials. |
| `vault.conflict` | 409 | Another state conflict. | Read the resource again. |
| `vault.revision_conflict` | 412 | `If-Match` is not the current revision. | Read the resource, then decide whether to retry with its current revision. |
| `vault.binding_revoked` | 409 | A message, tool result, or approval on a Session whose binding was revoked. | Start a new Session if the user still has access. |
| `vault.binding_expired` | 409 | The same, after the binding's `expires_at`. | Start a new Session. |
| `vault.profile_restricted` | 403 | A per-Session configuration change on a Session with Vault credentials. | Change the Agent configuration instead. |

**Temporary failures: retry with the same `Idempotency-Key`**

| Code | HTTP | Meaning |
|---|---:|---|
| `vault.unavailable` | 503 | Vault did not answer. A write may already have applied; the retry replays it. |
| `vault.runtime_unavailable` | 503 | Vault credentials cannot be used right now. |
| `vault.busy` | 503 | Too many concurrent validations. |
| `vault.credential_temporarily_unavailable` | 503 | The credential cannot be read right now. |
| `vault.key_unavailable` | 503 | The stored credential material can no longer be read. Submit new material with an update. |
| `vault.rate_limited` | 429 | Too many Vault requests. Honor `Retry-After` when present. |
| `vault.invalid_response` | 502 | Vault returned a response the gateway could not use. |

**Schedule routes**

Creating, updating, or enabling a
[Schedule with Vault credentials](../build/schedules.md#vault-credentials) can return these;
`session_access_denied` and `origin_session_deleted` also apply to other Schedules.
`type` holds the code in the runtime spelling shown here. For `vault_binding_revoked` and
`vault_binding_expired`, the body also has `code` set to `vault.binding_revoked` /
`vault.binding_expired`, as on Session routes, so `vaultSessionErrorCode()` /
`vault_session_error_code()` matches them. The other codes arrive as
`{ "error": { "type", "message" } }` without `code`. Keep a `status` fallback.

| `type` | HTTP | Cause | What to do |
|---|---:|---|---|
| `session_access_denied` | 403 | `sessionTarget` names a Session the Schedule cannot use: one that is deleted or archived, started by `sessions_spawn`, inside another Session's isolation tree, or not of this Agent. Creating an enabled Schedule for an archived or deleted Session, or enabling a Schedule whose target is archived or deleted, returns this for any Schedule unless `origin_session_deleted` applies; for a Schedule the Agent created with `cron` in an API Session or a channel conversation, so does any Session other than the one it was created in, on create and when enabling it. | Target a Session your application created with Vault fields, or put a grant on the Schedule. Delete a Schedule whose target is archived or deleted. For a Schedule the Agent creates with `cron`, use `current` or `isolated`. |
| `origin_session_deleted` | 409 | Enabling a Schedule the Agent created with `cron` in an API Session that has since been deleted. | Delete the Schedule. |
| `vault_binding_revoked` / `vault_binding_expired` | 409 | The woken Session's binding is revoked or expired. | Create a new Session and a new Schedule for it. |
| `vault_archived` | 409 | The grant names an archived Vault. | Use an active Vault. |
| `invalid_vault_request` | 400 | `isolation` without a non-empty `vault_ids`, `isolation: "shared"`, or `vault_binding_options.expires_at` in a grant, or a PUT that removes the grant or adds one to a Schedule created without it. | Fix the request, or delete the Schedule and create a new one. |
| `isolation_required` | 400 | A non-empty `vault_ids` without `isolation`. | Send `isolation: "session"`. |

When the Schedule is enabled, a grant is checked as Session creation is, so a Vault the Agent cannot see returns `404`, a
missing or ambiguous credential returns `409`, and a `credential_bindings` selection that does
not match returns `403 binding_denied`.

A failed MCP call inside a run is not an HTTP error. It appears in the event stream as
`agent.error` with `kind: "mcp_authentication_failed"` or `"mcp_connection_failed"`, the server
name, and a `reason`; check the credential's `health` and the binding.

## What is safe to retry

Retry safety is per operation, not per error. Nothing in the SDK retries for you.

| Operation | Safe to retry? | Why |
|---|---|---|
| `listModels`, `getAgent`, `getSession`, `listEvents`, `listAgentSkills`, and the other `list*` / `get*` reads | **Yes** | Reads. Retry on network errors and 5xx with exponential backoff. |
| `startAgent`, `stopAgent` | **Reconcile first** | A failed stop can follow a desired-state change. Read back before retrying. Warnings belong to successful responses; non-2xx still throws. |
| `deleteAgent` | **Reconcile first** | First success is 204; repeated deletion returns 404. Treat it as cleanup complete only for an Agent you know belonged to the unchanged key scope; a general 404 also hides inaccessible resources. |
| `streamEvents` | **Yes** | Reconnect with the last event's resume token — `{ cursor: ev.cursor }`. The server resumes the log; checkpoint after successful processing. This does not make application side effects exactly-once. Do **not** reconnect with `{ after: lastSeq }`: that selects the deprecated engine-only lane, which drops your own input events (`user.message`, `user.interrupt`, `user.tool_confirmation`, `user.custom_tool_result`, `system.message`). |
| `createAgent`, `createSession` | **Reuse the HTTP key** | Reuse the same stable `Idempotency-Key` and body. A new key means a new request. |
| `createSchedule` | **Stable ID and definition** | Reuse `schedule_id` with the same definition; a different definition conflicts. The HTTP key is not its deduplication mechanism. |
| `updateAgent`, `putAgentSkill`, `deleteAgentSkill` | **No** | Each success bumps `config_version`. After a timeout, `getAgent()` first and reconcile before you decide. |
| `updateSchedule`, `deleteSchedule` | **No** | Neither carries a cross-timeout idempotency guarantee. After a timeout, reconcile by listing the agent's schedules and reading their runs rather than sending the write again. |
| `postEvents` | **Reuse each event's key** | Retry the same message with its stable `idempotency_key` in the event body, not an HTTP header. Without it, a blind retry can deliver twice. |

### `Idempotency-Key` on the create calls

Idempotency works differently across operations. HTTP keys, event keys, stable resource IDs,
and content deduplication are separate mechanisms; none creates an exactly-once guarantee.
Agent and Session create methods take an HTTP key as a trailing argument. Two
common examples:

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

The uniqueness domain for agent create is `(agent.create, key)`. Replaying the same key with
an identical body returns the first result. Replaying it with a different body is
`409 idempotency_conflict`.

A key replays for a minimum window: at least 7 days for Agent create, and at least 24 hours for
Session create and the Agent webhook writes (create, rotate-secret, test, and redeliver). After
the stored result is cleaned up, the same key executes as a new request, so a late retry of
`createAgent()` creates a second Agent. Before retrying an older request, list your resources
and reconcile instead.

**Derive the key from something stable in your own system** - the id of the inbound message,
the row id of the job you are provisioning for - not from a value generated at call time. A
fresh random key on every attempt makes the header useless, because the retry is exactly the
call that needs to converge on the first one.

### `config_version` is not an idempotency receipt

The temptation is to use the version number to work out whether a write landed. It does not
work in either direction.

- **Configuration writes bump it, including a byte-identical one.** Ownership-only writes do not. There is no no-op
  detection, so "the version changed" does not mean your values changed anything.
- **Writes you did not make bump it too.** Right after `createAgent()` the gateway seeds the
  agent's model credentials, and each of those bumps the version: a create receipt saying `1`
  is commonly followed by a first `getAgent()` saying `3`.

```ts
const before = (await client.getAgent(agentId)).status?.config_version   // 4
await client.updateAgent(agentId, { labels: { probe: 'x' } })
const first  = (await client.getAgent(agentId)).status?.config_version   // 5
await client.updateAgent(agentId, { labels: { probe: 'x' } })            // identical body
const second = (await client.getAgent(agentId)).status?.config_version   // 6 - bumped anyway
```

Treat it as an opaque monotonic counter. To find out whether a timed-out `updateAgent()`
landed, read the values back out of `declared` and compare those.

For an atomic update precondition, pass a positive `expected_config_version` to `updateAgent()`.
If it no longer matches the current version, the request returns `409 active_config_changed`
without changing configuration. Re-read and recompute the intended change before retrying;
replacing only the version on an old body can overwrite another writer's changes.
Omit the field for unconditional last-write-wins updates. The separate `upgradeSystemPrompt()`
method requires its precondition and reports `409 config_version_changed`.

## A worked example

Provisioning that survives the two failures you will actually meet: a stopped agent, and a
create that may or may not have landed.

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

Three things this does on purpose:

- It narrows with `instanceof ZooworkError` before touching `.type`, so a transport failure
  propagates instead of being mistaken for an API answer.
- It branches on `type` where a type exists and falls back to `status` where one may not.
- It reuses the same `Idempotency-Key` on the retry. That is the whole point of the key.

## Next

- [TypeScript SDK reference](./typescript-sdk.md) - every method, type, and helper.
- [Agents](../build/agents.md) - start, stop, and the `config_version` semantics behind this page.
