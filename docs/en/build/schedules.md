---
description: Run scheduled Agent turns, including with Vault credentials, override their thinking level, inspect executions, and evaluate results.
---

# Schedules

Create a schedule when your Agent should run without a new message from your application.
Each firing dispatches work to the Agent. Inspect dispatch and the resulting run separately:
successfully starting work does not prove its result is complete or correct.

Use a backend API key with authority over the Agent and the `client` configured in
[Authentication](../get-started/authentication.md). Use `agentId` in TypeScript, `agent_id` in
Python, or `AGENT_ID` in curl. Python `await` examples run inside an async function. Start
the Agent before expecting it to execute scheduled work.

## Create a schedule

This example creates an enabled daily digest at 09:00 in Shanghai. Automatic firings are
active immediately; a manual trigger adds an execution without changing that cadence.
Choose the schedule and payload with that in mind.

Test the task text in an ordinary Session first; this checks the task, not schedule dispatch.
When testing the Schedule itself, choose a cadence whose next automatic firing is well after
your test window, and pause or delete it as soon as the test is complete. A short interval
keeps firing while enabled and can continue consuming credits.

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

| Field | Meaning |
|---|---|
| `schedule_id` | Your stable ID, matching `^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`. |
| `schedule` | Cadence. This example uses `kind: "cron"`, a cron `expr`, and an IANA `tz`. |
| `payload` | Work to dispatch. `agentTurn` uses a non-empty `message`. |
| `sessionTarget` | `isolated` creates a fresh session per firing. Omission has the same default. |
| `enabled` | Must be true for automatic and manual executions. It does not report a run result. |

The 201 receipt includes the public `schedule_id`. An older `schedule_name` field is retained
for compatibility; use `schedule_id` when addressing the endpoints below. Read the saved
definition with GET rather than expecting it in the create receipt.

Recreating the same ID with the same definition reconciles the existing schedule. The same
ID with a different definition returns 409. Use a stable ID to recover from a lost response;
see [Errors and retries](../reference/errors.md).

### Write the cron expression

Use a standard five-field expression (minute, hour, day of month, month, day of week) and set
the timezone in `tz` as an IANA name such as `Asia/Shanghai` or `UTC`. Create and update return
`400 invalid_request` for an unknown `tz` and for an expression the scheduler cannot parse, such
as a minute of `61`; the message names the problem. Do not put a `CRON_TZ=` or `TZ=` prefix in `expr`, and do not use macros
such as `@daily` or a six-field form. The API passes `expr` to the scheduler as written and
does not reject these forms, so a non-standard expression can be accepted and fire at a time
you did not intend. Read the saved definition back with GET and check `scheduleSpec`.

### When firings overlap

A firing does not wait for the previous run to finish. With the default `isolated` target,
each firing opens a new Session, so if a run is still going when the next firing arrives, the
two runs execute in parallel. With `sessionTarget: "session:<session_id>"`, an `agentTurn`
firing waits in that Session until the current turn finishes. Choose an interval longer than
a typical run, or target one Session when runs must not overlap.

### Choose the conversation

Use `sessionTarget: "session:<session_id>"` to target an existing session of this Agent.
`sessionTarget` is immutable after creation. Create another schedule when the conversation
target must change. A target Session with Vault credentials has extra rules; see
[Schedules with Vault credentials](#vault-credentials).

### When the target Session is archived or deleted {#target-session-archived-or-deleted}

A Schedule that targets one Session, with `session:<session_id>` or, for a Schedule the Agent
created with `cron`, `current`, stops when that Session is archived or deleted. Its next firing
delivers nothing: the run is recorded as `skipped`, `schedule.skipped` has `reason`
`target_session_archived` or `target_session_deleted`, and the Schedule is paused with the same
`pauseReason`. A Schedule with `deleteAfterRun: true` is deleted instead when the target is
deleted, and paused when the target is only archived. `isolated` Schedules are not affected.
When the target Session has Vault credentials and its binding is also revoked or expired, an
archived target pauses the Schedule with `vault_binding_revoked` or `vault_binding_expired`
instead, and a Schedule with `deleteAfterRun: true` is deleted. When the Agent created the
Schedule with `cron` in an API Session and that Session is deleted, the reason is
`origin_session_deleted`; see [`cron` in API Sessions](#cron-in-api-sessions).

- The Schedule stops at its next firing, not when the Session is archived or deleted.
- Creating an enabled Schedule for an archived or deleted Session, or enabling a disabled one,
  returns `403 session_access_denied`; for a Schedule the Agent created with `cron` in an API
  Session that has since been deleted, enabling returns `409 origin_session_deleted` instead.
  The API has no operation that unarchives or restores a Session, so such a Schedule cannot run
  again; delete it.
- Other updates through the Schedule routes, such as a new name or cadence or
  `enabled: false`, are accepted before and after the pause, and a Schedule that is still enabled pauses at its next firing. This also
  holds for a Schedule the Agent created with `cron` in a Session with Vault credentials or
  isolation, except that while it is still enabled and that Session's binding is revoked or
  expired, an update that keeps it enabled returns `409 vault_binding_revoked` or
  `409 vault_binding_expired`; send `enabled: false` first. The exception is a Schedule your application created to
  [wake a Session with credentials](#wake-a-session-with-credentials): once that Session is
  archived or deleted, every update returns `403 session_access_denied`, and you can only
  delete the Schedule.

The `isolated` target is not Session isolation. The Session it creates separates
conversation history only and uses the Agent's workspace and memory. See
[An agent per user](./per-user-agents.md) for file and memory isolation.

### `cron` in channel conversations {#cron-in-channel-conversations}

In a conversation that reaches the Agent through a [channel](./channels.md), such as a Feishu
group topic or direct message, the Agent's `cron` tool follows the same target rule as in
[API Sessions](#cron-in-api-sessions):

- The target is the conversation's own Session (`current`, or `session:<session_id>` naming it)
  or `isolated`, a new Session per firing. Another Session returns `403 session_access_denied`,
  also for a Schedule created disabled, and also when the same person can use that Session in
  the same channel, such as another topic of the same group. A Session that does not exist gets
  the same answer. To schedule work in another conversation, send it a message and let the
  Agent create the Schedule there.
- A Schedule that already targets another Session is not delivered. While that Session is
  neither archived nor deleted, each firing is recorded as a failed run with
  `schedule.dispatch_failed`, whose `error_class` is `SCHEDULE_SESSION_ACCESS_DENIED`, and the
  Schedule is not paused. One with `deleteAfterRun: true` is deleted after that firing, and
  `schedule.dispatch_failed` is its last event; no `schedule.deleted` follows. Once that Session is archived or deleted, the next firing pauses or
  deletes it as described in
  [When the target Session is archived or deleted](#target-session-archived-or-deleted). Your
  application can rename, pause, and delete it through the Schedule routes. The Agent can change
  or pause it only while it can still use that Session, and can always delete it. Enabling it
  again returns `403 session_access_denied`, for your application and for the Agent.
- Unlike in API Sessions, deleting the conversation's Session stops only the Schedules that
  target it (`current`, or `session:<session_id>` naming it): their next firing is skipped and
  pauses them with `target_session_deleted`, or deletes them when they have
  `deleteAfterRun: true`. An `isolated` Schedule keeps firing; delete it through the Schedule
  routes when it is no longer needed. `origin_session_deleted` does not apply to channel
  conversations.
- Schedules your application creates through the Schedule routes can still target any Session
  of the Agent.

## Inspect and trigger once

For curl, set `SCHEDULE_ID=daily-digest`. Read the saved definition:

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

Read responses use a different vocabulary from create requests. They include the public
`schedule_id` alongside compatibility fields. Change the cadence through `schedule`, not by
copying a read response's `scheduleSpec` back into an update.

Trigger a manual firing of the enabled schedule without changing the cadence. If you paused
the schedule, [enable it](#enable-pause-and-delete) first; doing so also activates automatic firings:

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

The trigger receipt acknowledges a request, not execution or completion. A disabled schedule
can return `triggered: true` and then be skipped with `schedule.skipped` / `reason: "disabled"`.
A firing whose Agent or Computer is not running is skipped the same way with
`reason: "runtime_stopped"`. Do not use a disabled schedule as a manual-only test mode. Its run list can also lack `status`
and `session_id`; missing fields are not evidence of success. Inspect recent firings next:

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

The SDK methods return the run list; HTTP returns it in the `runs` array.
`limit` defaults to 20 and is capped at 100. Entries can come from different sources; read
`source` before interpreting source-specific fields. Follow available run/session correlation
with [Events](./events.md), [run output](./session-operations.md#read-output-for-one-run), or
[Webhooks](./webhooks.md). A skipped or failed dispatch is different from a run that started
and later failed.

## Enable, pause, and delete

To resume a paused schedule, enable it before a manual trigger. This also enables automatic firings:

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

Use the same update with `enabled:false` to pause future executions, including manual triggers. Pausing does not
cancel work already dispatched; use a [session interrupt](./events.md#user-interrupt) when
you also need to stop its current run. The platform can also pause a Schedule that can no
longer run, for example when its Vault credentials are no longer usable or its target Session
was archived; see [Paused by the platform](#paused-by-the-platform).

Delete the schedule when it is no longer needed:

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

Stopping or deleting an Agent does not delete its schedules. While the Agent or its Computer
is not running, the schedules stay defined and each firing is skipped with `schedule.skipped` /
`reason: "runtime_stopped"`; skipped firings do not run later. Manage the schedule lifecycle
explicitly, and delete schedules before you delete the Agent: after deletion, the schedule
routes return 404. See [Stop and delete](./agents.md#stop-and-delete). After an uncertain update/delete response, read or list schedules to
reconcile state instead of assuming a retry cannot change anything.

## Payloads and limits

The minimal flow uses `agentTurn`. Its additional fields include `model`, `thinking`,
`toolsAllow`, `timeoutSeconds`, and the `outcome` described below. `timeoutSeconds` limits
execution time; it is not a monetary budget, and `0` removes that timeout override.

If the model ends a scheduled turn without a reply and the turn has nothing else to deliver, such
as a published Artifact or a `message` tool send, the runtime retries the model call once. A
second empty reply fails the run instead of announcing nothing.

The management HTTP API also recognizes `systemEvent` and `command` payloads. They are
different execution modes, not alternate ways to write an `agentTurn` message. Agent-created
schedules have narrower rules than management requests. Do not apply their limits to every
API call, or assume that runtime scheduling tools and the public SDK expose identical options.

The public session API has no spending-cap or budget-resume contract. Use
[Usage](../reference/usage.md) for consumption visibility; setting a timeout or pausing a
schedule does not undo consumption already incurred.

### Usage attribution {#usage-attribution}

Usage from each firing is attributed to the API key that created the Schedule: the key that
called create, or, for a Schedule the Agent created with `cron`, the key of the turn in which
the Agent created it. When that turn did not come from an API key, the usage is not
attributed to a key. The organization that owns the Agent pays in every case.

- An update made with another key does not change the attribution.
- After the creator key is revoked, later firings still carry its ID.
- This applies to Schedules created from 2026-12-13. Firings of Schedules created earlier are
  not attributed to a key.

A GET of one Schedule returns the attribution in `originMetadata.usageAttribution`. List items
do not include it. `apiKeyId` is the key's ID, never its secret.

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

The example omits the other fields of the response.

## Schedules with Vault credentials {#vault-credentials}

Available in production since 2026-12-13. A Schedule can run work with a user's
[Vault](./vault.md) credentials in three ways:

| Way | Created by | Each firing |
|---|---|---|
| [Wake a Session with credentials](#wake-a-session-with-credentials) | Your application | Adds a turn to that Session, which uses its own binding. |
| [Grant credentials to the Schedule](#grant-credentials-to-a-schedule) | Your application | Creates a new `session` Session with a new binding. |
| [`cron` in an API Session](#cron-in-api-sessions) | The Agent, with its `cron` tool | Runs in the current Session, or creates a Session that inherits its credentials. |

None of these has a conversation to announce to, so `delivery.mode` must be `none`. Learn
about firings from [webhooks](./webhooks.md): `schedule.dispatched` carries the `session_id` of
the Session that runs the firing, and `run.*` events follow its run. A skipped firing sends
`schedule.skipped` instead, without a `session_id`. In the [runs list](#inspect-and-trigger-once),
every entry of a Schedule that targets one Session (`session:<id>`, or the current Session with
`cron`) carries that Session's `session_id`, skipped firings included. An entry of an
`isolated` Schedule, including one with a grant, carries the `session_id` of the Session that
its firing created, and has none when that Session does not exist: the firing was skipped
before creating it, or the Session was deleted. Read the Session through the Sessions API.

::: warning Decide whether an Agent that serves several users keeps `cron`
`cron` is provided by default, and only the Agent's `tool_policy` decides whether the Agent can
schedule its own work; there is no per-Session switch. In a Session with an end user's
credentials, the Agent can create unattended Schedules that keep using those credentials. To
prevent this, deny `cron` in the Agent's
[`resource.tool_policy`](./tools.md#narrowing-the-tool-set-with-tool-policy):

```json
{"deny":["cron"]}
```

If the policy already has `deny`, add `cron` to it. An update replaces the whole policy, so
send the rest of it too. The Agent then cannot create Schedules in any Session.

Denying `cron` does not pause or delete Schedules the Agent already created; they keep firing
with the credentials of the Session that created them. List the Agent's Schedules and skip items with `completed: true`: they are Schedules
with `deleteAfterRun: true` that have fired and been deleted, and a GET of them returns `404`. GET each of the others and delete those whose
`originMetadata.surface` is `"session_api"`; those that also have `originMetadata.vaultBindingId`
were created in a Session with Vault credentials. Schedules the Agent created in a channel
conversation also have `origin: "agent"` but no `surface`; keep them unless you want them gone.
List items do not include `origin` or `originMetadata`.
:::

### Wake a Session with credentials {#wake-a-session-with-credentials}

Set `sessionTarget: "session:<session_id>"` to a Session of the same Agent that has Vault
credentials. Each firing adds a turn to that Session, using its own binding. When the Session
is busy, the firing waits behind the current turn.

- The target must not be deleted or archived and must hold its own binding: a Session started
  by `sessions_spawn`, or one inside another Session's isolation tree, does not qualify.
  Otherwise create returns `403 session_access_denied`.
- `delivery.mode` must be `none`, and `wakeMode: "next-heartbeat"` is refused. Both return
  `400`.
- If the binding is already revoked or expired when you create or enable the Schedule, the
  request returns `409 vault_binding_revoked` or `409 vault_binding_expired`.
- Only your application can create this Schedule. The Agent's `cron` tool cannot target another
  Session with credentials.
- If the target is archived or deleted later, its next firing is skipped and the Schedule
  paused, as described in
  [When the target Session is archived or deleted](#target-session-archived-or-deleted). When
  the binding is also revoked or expired, `pauseReason` is `target_session_deleted` for a
  deleted Session and the binding's reason for an archived one; with `deleteAfterRun: true`
  the Schedule is then deleted. As soon as the Session is archived or deleted, every update of
  the Schedule, including a new name or `enabled: false`, returns
  `403 session_access_denied`, also before that firing; delete it.

### Grant credentials to a Schedule {#grant-credentials-to-a-schedule}

Send the Vault fields of [Session creation](./vault.md#start-a-session-with-the-vault) with the
Schedule: `isolation`, `vault_ids`, and optionally `credential_bindings` and
`external_user_ref`. Each firing creates a new `session` Session with a new binding and runs one
turn in it. The SDKs pass these fields through as plain fields of the Schedule input.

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

Shape rules, checked on create and PUT:

- `isolation` must be `session`. `isolation: "shared"`, `isolation: "session"` without a
  non-empty `vault_ids`, or `vault_binding_options.expires_at` returns
  `400 invalid_vault_request`. A non-empty `vault_ids` without `isolation` returns
  `400 isolation_required`, and an unknown `isolation` value `400 invalid_request`.
- On create, `vault_ids: []` or `null` with no other Vault field is ignored, and the Schedule
  is created without credentials. On a Schedule that has a grant, a PUT with such a value
  returns `400 invalid_vault_request`, as described below. When you declare a grant, always
  send `isolation: "session"` with a non-empty `vault_ids`.
- `sessionTarget` must be `isolated` or omitted, and `delivery.mode` must be `none`. `command`
  payloads and `wakeMode: "next-heartbeat"` are refused.
- The Schedule has exactly one time rule: one cron expression, one `every` interval, or one `at`
  time, with at least 5 minutes between firings.
- Declare the grant at creation. A PUT without the grant fields keeps the stored grant, and a
  PUT with them replaces it as a whole. A PUT cannot remove the grant or add one to a Schedule
  created without it; it returns `400 invalid_vault_request`. Delete the Schedule instead.
- Only your application can declare a grant. The Agent's `cron` tool cannot.

Creating an enabled Schedule, enabling one, and a PUT on an enabled one check the grant as
Session creation does; a Schedule created with `enabled: false` is checked when you enable it.
A Vault the Agent cannot see
returns `404`, an archived Vault `409 vault_archived`, a missing or ambiguous credential
`409`, and a `credential_bindings` selection that does not match `403 binding_denied`. Every
firing checks it again. Other behavior:

- The binding of each Session a firing creates expires 24 hours after the firing and cannot be
  extended.
- Revoking the binding of one of those Sessions affects only that Session; the next firing
  creates a new one. To stop the Schedule, pause or delete it, or archive the Vault it uses.
- Sessions that firings create are not deleted automatically. Delete them yourself.

Management reads, GET and list, return the stored grant as `vaultGrant`:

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

`credential_bindings` holds `{ "server_name", "credential_id" }` entries, and
`external_user_ref` is `null` when you did not send it.

### `cron` in API Sessions {#cron-in-api-sessions}

In a Session created through the Sessions API, the Agent can use its `cron` tool to schedule
its own work. This needs no change to the Agent: every Agent that keeps `cron` has it.

- Delivery is always `none`. A request for `announce` returns an error the model sees.
- The Agent sees and changes only the Schedules created in the same Session. Your application
  manages every Schedule of the Agent, including these, through the Schedule routes.
- The target is the current Session (`current`, or `session:<session_id>` naming it) or
  `isolated`, whether or not the Session has Vault credentials or isolation. Another Session
  returns `403 session_access_denied`, also for a Schedule created disabled. To schedule work in
  another Session, send that Session a message and let the Agent create the Schedule there.
  [Channel conversations](#cron-in-channel-conversations) follow the same rule.
- A Schedule that already targets another Session is not delivered. While the other Session is
  neither archived nor deleted and this Session is not deleted, each firing is recorded as a
  failed run with `schedule.dispatch_failed`, whose `error_class` is
  `SCHEDULE_SESSION_ACCESS_DENIED`, and the Schedule is not paused. One with
  `deleteAfterRun: true` is deleted after that firing, and `schedule.dispatch_failed` is its last
  event. Once one of those
  happens, the next firing pauses or deletes it as described in
  [When the target Session is archived or deleted](#target-session-archived-or-deleted) and in
  the last item of this list. Your application can pause or delete it through the Schedule
  routes. The Agent can change or pause it only while the other Session is a Session created
  through the API that is not deleted and has neither Vault credentials nor isolation, and can
  always delete it. Enabling it again returns
  `403 session_access_denied`, or `409 origin_session_deleted` once this Session is deleted.
- In a Session with Vault credentials or `isolation: "session"`, an `isolated` Schedule creates
  a new Session per firing. With credentials, its binding derives from the current Session's
  root binding, with the same credentials and expiry. With isolation, it joins the current
  Session's isolation tree. Such a Schedule needs exactly one time rule, at least 5 minutes
  apart, and the Sessions it creates cannot use `sessions_spawn`.
- `cron` takes no credential parameters. A Schedule uses only the credentials the current
  Session already has.
- A Schedule created in a Session with credentials pauses when that Session's binding is
  revoked or expires.
- When the current Session is archived, a Schedule that targets it pauses at its next firing
  with `target_session_archived`. If the Session has Vault credentials whose binding is also
  revoked or expired, it pauses with `vault_binding_revoked` or `vault_binding_expired` instead,
  and a Schedule with `deleteAfterRun: true` is deleted; see
  [When the target Session is archived or deleted](#target-session-archived-or-deleted).
- When the Session is deleted, every Schedule created in it stops, whatever its target and
  whether or not the Session has credentials or isolation. Its next firing delivers nothing, and
  the Schedule is paused with `pauseReason: "origin_session_deleted"`; a Schedule with
  `deleteAfterRun: true` is deleted instead. It stops at that firing, not when the Session is
  deleted. Enabling it again returns `409 origin_session_deleted`; renaming, pausing, and
  deleting it still work.

### Paused by the platform {#paused-by-the-platform}

When a firing finds that the Schedule can no longer run, because its credentials are unusable,
the API Session in which the Agent created it with `cron` is deleted, or its target Session is
archived or deleted, it starts
no turn and creates no Session, the run is recorded as `skipped`, and the Schedule is paused.
The firing sends `schedule.skipped`, whose `data.reason` is the `pauseReason` value from the
table below. A Schedule with `deleteAfterRun: true` is deleted instead of paused, unless its
target Session is only archived and the Vault binding, if any, is still usable. When it is deleted, no `schedule.paused` or `schedule.deleted`
follows: `schedule.skipped` is the only event. The list of the Agent's Schedules then shows it with `completed: true` and `lastRunStatus: "skipped"`, and a GET of it
returns `404`. Read responses of a paused Schedule have
`enabled: false` and `pauseReason`. The `schedule.paused` webhook carries the same value as
`data.pause_reason`.

| `pauseReason` | Cause |
|---|---|
| `vault_binding_revoked`, `vault_binding_expired` | The binding of the woken Session, or of the Session where the Agent created the Schedule with `cron`, was revoked or expired. |
| `vault_grant_vault_not_found`, `vault_grant_vault_archived`, `vault_grant_credential_missing`, `vault_grant_credential_ambiguous`, `vault_grant_binding_denied`, and other `vault_grant_*` values | The Schedule's grant can no longer create a Session, for example because the Vault was deleted or archived. |
| `origin_session_deleted` | The API Session where the Agent created the Schedule with `cron` was deleted. Deleting a channel conversation's Session does not set this reason. |
| `target_session_archived`, `target_session_deleted` | The Session the Schedule targets was archived or deleted. See [When the target Session is archived or deleted](#target-session-archived-or-deleted). |

Treat an unknown `pauseReason` as paused by the platform. Before you enable such a Schedule
again:

- `vault_binding_revoked` / `vault_binding_expired`: revocation and expiry cannot be undone, and
  enabling returns `409` with the same code. Delete the Schedule and create a new one for a new
  Session.
- `origin_session_deleted`: enabling returns `409 origin_session_deleted`. Delete the Schedule.
- `target_session_archived` / `target_session_deleted`: enabling returns
  `403 session_access_denied`, or `409 origin_session_deleted` when the Agent created the
  Schedule with `cron` in an API Session that has since been deleted. The API cannot unarchive or
  restore the Session. Delete the Schedule.
- `vault_grant_*`: fix the Vault or credential, then enable it; enabling checks the grant again.

If the single `at` time of a paused Schedule has passed, enabling it does not run it, and the
missed firing does not run later. Send a new future `at` time together with `enabled: true` in
the same update, or delete the Schedule and create a new one.

Transient failures, such as a timeout, fail only that firing and do not pause the Schedule.
While the Agent is stopped or deleted, firings are skipped with `reason: "runtime_stopped"` as
for any Schedule, and the Schedule is not paused.

## Override the thinking level {#override-the-thinking-level}

An `agentTurn` payload can set `thinking` to override the Agent's `model.thinking` for this
Schedule's turns. Use `off`, `low`, `medium`, `high`, or `max`. The actual model's
[thinking capabilities](../reference/models.md#thinking-capabilities) still apply, including
when the Schedule selects `payload.model`.

::: code-group

```ts [TypeScript]
await client.updateSchedule(agentId, scheduleId, {
  payload: { kind: 'agentTurn', thinking: 'low' },
})

// Follow the Agent's thinking level again.
await client.updateSchedule(agentId, scheduleId, {
  payload: { kind: 'agentTurn', thinking: null },
})
```

```python [Python]
await client.update_schedule(agent_id, schedule_id, {
    "payload": {"kind": "agentTurn", "thinking": "low"},
})

# Follow the Agent's thinking level again.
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

| Update value | Result |
|---|---|
| Omitted, empty, or whitespace-only string | Keep the stored override. |
| `null` | Clear the override and follow the Agent's level. |
| A level | Set the override for later firings. |

Schedule writes trim and lowercase new values. Legacy `xhigh`, `minimal`, and `adaptive`
normalize to `max`, `low`, and `medium`. An existing value written back unchanged keeps its
original spelling; only new or changed values normalize. Other non-null values return `400 invalid_request`. These permissive spellings apply to Schedule payloads;
Agent `model.thinking` accepts only the five exact levels or `null`. Other payload kinds do
not use `thinking`. A platform safety override and the reply-truncation recovery described
under [Agent thinking](./agents.md#set-the-thinking-level) also apply to scheduled turns.

## Evaluate a scheduled result

This optional setting evaluates scheduled `agentTurn` work. It is not a general Session
outcome resource, and it is separate from the application-owned outcome labels described in
[Agent trajectories](../get-started/trajectories.md).

An outcome specifies what the scheduled Agent should produce and how to check it. The
runtime evaluates each candidate, feeds back a revision request, and repeats up to the
configured iteration limit. Keep criteria concrete: a digest that includes a source link for
each factual claim is easier to check than a digest that is merely “good.”

Add `outcome` to an `agentTurn` payload when creating or updating the schedule:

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

This example updates the existing schedule. To configure an outcome at creation, include
the same `payload` alongside the schedule ID and cadence. It is not a session event.

| Outcome field | Meaning |
|---|---|
| `description` | Required target, up to 4,096 characters. |
| `evaluator` | Required evaluator. This example uses a `rubric` with inline `text`, up to 32,768 characters. A rubric evaluator can optionally select `model`. |
| `maxIterations` | Defaults to 3; accepts 1–5. |
| `publish` | `after_satisfied` by default, or `always` / `never`. Evaluation and publication are separate decisions. |

With `after_satisfied`, publication waits for an accepted result. `always` allows publication
without waiting for acceptance; `never` suppresses publication. Revision iterations remain
within the same logical run. Observe evaluator progress through its events and the
`outcome.evaluated` webhook, then inspect the run's terminal result.

| Result | Terminal run behavior |
|---|---|
| `satisfied` | Succeeded. |
| `needs_revision` | Continue evaluating another candidate while iterations remain. |
| `failed` or `max_iterations_reached` | Failed; under the default publication policy, an unaccepted result is not published. |
| `interrupted` | Aborted. |
| `evaluator_error` | Fails closed as an evaluator failure, rather than treating the candidate as accepted. |

When updating, an omitted `payload.outcome` preserves the stored setting; `null` explicitly
clears the rendered default; an object replaces the outcome configuration. Outcome changes
belong to the management API, not to Agent-created scheduling tools.

Current evaluation supports scheduled `agentTurn` work, not ordinary interactive sessions or
heartbeat turns. `user.define_outcome` is not an accepted session event. File/reference rubrics
and subagent evaluators are not supported. A command evaluator is a separate advanced mode;
this guide does not substitute a shell command for the inline rubric.

For application-side quality labels and evaluation datasets, see
[Trajectories](../get-started/trajectories.md). Those labels are distinct from a runtime outcome.
