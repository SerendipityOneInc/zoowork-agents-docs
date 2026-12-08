---
description: Configure built-in tools, generate images, video and speech, connect tools executed by your application, and observe their results.
---

# Tools

An Agent calls tools during a run to work with files, commands, the web, and your own services.
ZooWork executes built-in tools in the managed runtime. Your application executes custom tools
and returns their results; [MCP servers](./mcp.md) provide tools the platform calls remotely.

Examples reuse the client and Agent from [Quickstart](../get-started/quickstart.md). Python calls run inside an async function. For curl, complete the environment setup in [Authentication](../get-started/authentication.md).

## Basic Agent tools

These common tools are on the default tool surface for an active Agent with an empty
`tool_policy`. This page does not list every tool: the runtime and deployment decide the full
surface, and [media generation tools](#media-generation-tools) and the tools described on other
pages are available too. Visibility does not guarantee a call will succeed: the sandbox backend
or web proxy must also be available, and file access and network requests remain subject to
their respective limits.

| Tool | What the Agent can do | Boundary |
|---|---|---|
| `read` | Read a sandbox file. | Relative paths resolve under `/workspace`. |
| `glob` | Find sandbox files by glob pattern. | Read-only. Hidden when `tool_policy.deny` matches `read`; an explicit `allow` list must name it. |
| `grep` | Search sandbox text files by regular expression or fixed string. | Read-only. The same `read` rule as `glob` applies. |
| `session_search` | Search the original text of earlier conversation, including parts compacted out of context. | Read-only. Searches the current Session and the Sessions it started. |
| `write` | Create or replace a sandbox file. | Writes must stay within declared writable roots. |
| `edit` | Change text in an existing sandbox file. | The same writable-root limit applies. |
| `apply_patch` | Apply a patch to sandbox files. | The same writable-root limit applies. |
| `exec` | Run a command in the sandbox. | The Environment controls installed software and sandbox network access. |
| `process` | Continue or stop a command started by `exec`. | Requires a process from the current Agent runtime. |
| `web_fetch` | Fetch and extract an HTTP(S) page. | Uses the platform proxy; it does not control a browser. |
| `web_search` | Search the web. | Uses the configured platform search service. |
| `web_image_search` | Search for images. | Uses the configured platform search service. |

See the [cloud sandbox reference](./cloud-sandbox-reference.md) for installed software and
resource sizes. Sandbox `networking` governs commands such as `curl` in `exec`; `web_fetch` and the
search tools use platform services outside that sandbox network path. Use `tool_policy` to
remove those web tools from the Agent's tool surface when necessary.

These are Agent tools, not SDK methods to invoke by name. The SDK's separate
`exec(agentId, args)` runs a command in an agent-scope sandbox outside the Agent's tool loop.
Use it to prepare or inspect the workspace. The sandbox environment also holds variables the
platform sets for its own runtime, including model credentials. They are not a supported
interface: do not read them from your commands or scripts, and do not use them to call models
or other platform services. Model calls made that way are not recorded in the Agent's runs. To
generate images, video, or speech, ask the Agent to use the
[media generation tools](#media-generation-tools).

## Narrowing the tool set with `tool_policy`

`tool_policy` lives on the Agent resource. An empty object applies no policy restriction;
runtime and configuration gates still decide which tools are visible. A non-empty object is
used to narrow tool availability and configure call rules. `allow` and `deny` choose which
tools are exposed; `permissions` can require approval before a call. See
[Permission policies](./permissions.md).

ZooWork uses `allow` and `deny` names in `tool_policy`; it does not use a per-tool
`enabled` setting.

### Disable selected tools

For a new Agent, hide the three web tools while leaving other tools subject to their
normal runtime gates:

::: code-group

```ts [TypeScript]
await client.createAgent({
  resource: {
    name: 'report-agent-no-web-tools',
    tool_policy: { deny: ['web_fetch', 'web_search', 'web_image_search'] },
  },
})
```

```python [Python]
await client.create_agent(
    {
        "name": "report-agent-no-web-tools",
        "tool_policy": {
            "deny": [
                "web_fetch",
                "web_search",
                "web_image_search"
            ]
        }
    },
)
```

```bash [curl]
curl -sS --fail-with-body --request POST "$ZOOWORK_BASE_URL/agents" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY" \
  -H 'Content-Type: application/json' \
  --data-binary @- <<'JSON'
{
  "resource": {
    "name": "report-agent-no-web-tools",
    "tool_policy": {
      "deny": [
        "web_fetch",
        "web_search",
        "web_image_search"
      ]
    }
  }
}
JSON
```

:::

For an existing Agent, replace its policy to hide one tool:

::: code-group

```ts [TypeScript]
await client.updateAgent(agentId, {
  tool_policy: { deny: ['web_search'] },
})
```

```python [Python]
await client.update_agent(agent_id,
    {
        "tool_policy": {
            "deny": [
                "web_search"
            ]
        }
    },
)
```

```bash [curl]
curl -sS --fail-with-body --request PUT "$ZOOWORK_BASE_URL/agents/$AGENT_ID" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY" \
  -H 'Content-Type: application/json' \
  --data-binary @- <<'JSON'
{
  "tool_policy": {
    "deny": [
      "web_search"
    ]
  }
}
JSON
```

:::

The update replaces the **entire** previous `tool_policy`. Include any other rules you
still need in the submitted object.

### Allow only selected tools

An `allow` list narrows the ordinary tool surface. This policy admits `read`, `write`,
and `exec` from that surface, subject to their normal runtime gates:

::: code-group

```ts [TypeScript]
await client.createAgent({
  resource: {
    name: 'report-agent',
    tool_policy: { allow: ['read', 'write', 'exec'] },
  },
})
```

```python [Python]
await client.create_agent(
    {
        "name": "report-agent",
        "tool_policy": {
            "allow": [
                "read",
                "write",
                "exec"
            ]
        }
    },
)
```

```bash [curl]
curl -sS --fail-with-body --request POST "$ZOOWORK_BASE_URL/agents" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY" \
  -H 'Content-Type: application/json' \
  --data-binary @- <<'JSON'
{
  "resource": {
    "name": "report-agent",
    "tool_policy": {
      "allow": [
        "read",
        "write",
        "exec"
      ]
    }
  }
}
JSON
```

:::

If a name appears in both `allow` and `deny`, `deny` wins.
Special system turns can add contextual tools outside the ordinary surface.

These examples control the Agent's model tool surface. Denying web tools does not stop a
sandbox command started through `exec` from accessing the network; set the Environment's
`networking` policy for sandbox egress.

### Restore the default tool surface

To remove all policy restrictions and return to the runtime's default tool surface, send
`{}`:

::: code-group

```ts [TypeScript]
await client.updateAgent(agentId, { tool_policy: {} })
```

```python [Python]
await client.update_agent(agent_id,
    {
        "tool_policy": {}
    },
)
```

```bash [curl]
curl -sS --fail-with-body --request PUT "$ZOOWORK_BASE_URL/agents/$AGENT_ID" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY" \
  -H 'Content-Type: application/json' \
  --data-binary @- <<'JSON'
{
  "tool_policy": {}
}
JSON
```

:::

The default still depends on runtime and deployment configuration. Every PUT that names
`tool_policy` replaces that policy as a whole; omitting it preserves the existing policy.
MCP approval defaults declared in `mcp` remain in effect when `tool_policy` is cleared.

Four more things to know before you rely on it.

**Every PUT bumps `config_version`**, including one that changes nothing, so do not re-PUT the
policy on every turn. See [Errors and retries](../reference/errors.md).

**The policy is validated on every write that renders the configuration**: Agent creation,
`updateAgent()`, and Skill assignment changes. If the runtime cannot parse `tool_policy.rules`,
`afterRules`, `loopDetection`, or `asyncCompletion`, the write returns `400 invalid_request`
and no new `config_version` is saved. Examples are a `rules` or `afterRules` value that is not
an array or has more than 64 entries, a rule without an `id`, an unknown `action`, an
unsupported `argsPattern` or `resultPattern`, and a `rules`, `afterRules`, or `loopDetection`
value larger than 32 KiB as serialized JSON. The message names the field path and the reason,
such as `tool_policy.rules must be an array with at most 64 entries`, and never echoes the
value. Fix the field and send the whole corrected `tool_policy`.

**`argsPattern` and `resultPattern` use RE2 syntax.** A pattern is at most 512 characters.
Lookahead, lookbehind, backreferences and inline flags such as `(?i)` are rejected, and so is a
pattern whose nesting or compiled size is too large. The message for a rejected pattern names
its field, such as `tool_policy.rules[3].match.argsPattern must be a supported RE2 expression
within the pattern limits (512 characters, depth 32, program size 1024); lookaround and
backreferences are not supported`.

**The identifiers are platform-defined.** The table above lists the basic names. A turn's
`agent.tool` events confirm names actually called, but the absence of a name from those events
does not mean the tool was unavailable.

### Tool-name patterns

Policy entries accept three forms:

- `*` matches every tool.
- `read` matches that exact tool name.
- `mcp__pricing__*` matches every tool whose name starts with `mcp__pricing__`.

Only one trailing `*` has prefix semantics. Other placements such as `mcp__*__quote` or
`*search` match nothing. The same matching rules apply to `allow`, `deny`, rule `match` and
`afterRules`, plus deferred MCP `pinned` entries. `alsoAllow` is deliberately narrower: its
entries are always exact names. When several policy rules could apply, the first matching rule
wins.

This matters for MCP because one server exposes several native names under the common
`mcp__<server>__` prefix. Use an exact entry for one MCP tool and a trailing-prefix entry only
when you intend to cover every tool from that server.

The agent resource also accepts `sandbox: { scope: 'agent' | 'session' }`. The field is
independent from tool availability. What is installed in the sandbox is governed by the
[Environment](./environments.md), not by `tool_policy`.

## Application-executed custom tools

Declare a custom tool when the model should pause mid-turn, ask your application to do some
work, and continue with the result. The platform publishes the declaration to the model but
does not execute the tool itself.

Use a custom tool when your backend should query a database or call a service it already
accesses. Use [MCP](./mcp.md) when the platform should call a compatible remote server directly.
For a complete application example, see [Connect a knowledge base](./retrieval.md).

### Declare the tool

`resource.custom_tools` is replace-on-write. A declaration has a name, description, object
JSON Schema, and optional result timeout:

::: code-group

```ts [TypeScript]
const agent = await client.createAgent({
  resource: {
    name: 'pricing-agent',
    custom_tools: [
      {
        name: 'lookup_price',
        description: 'Look up one SKU in the pricing service.',
        input_schema: {
          type: 'object',
          properties: { sku: { type: 'string' } },
          required: ['sku'],
        },
        timeoutMs: 600_000,
      },
    ],
  },
})
```

```python [Python]
agent = await client.create_agent(
    {
        "name": "pricing-agent",
        "custom_tools": [
            {
                "name": "lookup_price",
                "description": "Look up one SKU in the pricing service.",
                "input_schema": {
                    "type": "object",
                    "properties": {
                        "sku": {
                            "type": "string"
                        }
                    },
                    "required": [
                        "sku"
                    ]
                },
                "timeoutMs": 600000
            }
        ]
    },
)
```

```bash [curl]
curl -sS --fail-with-body --request POST "$ZOOWORK_BASE_URL/agents" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY" \
  -H 'Content-Type: application/json' \
  --data-binary @- <<'JSON'
{
  "resource": {
    "name": "pricing-agent",
    "custom_tools": [
      {
        "name": "lookup_price",
        "description": "Look up one SKU in the pricing service.",
        "input_schema": {
          "type": "object",
          "properties": {
            "sku": {
              "type": "string"
            }
          },
          "required": [
            "sku"
          ]
        },
        "timeoutMs": 600000
      }
    ]
  }
}
JSON
```

:::

An Agent accepts at most 32 custom tools. `name` matches
`^[a-zA-Z0-9_-]{1,64}$`, must be unique, and cannot shadow a built-in, MCP, memory, or
runtime-reserved tool. `description` is non-empty and at most 4 KiB. `input_schema` must
have `type: 'object'` and is at most 16 KiB. `timeoutMs` defaults to 600,000 ms and is at
most 86,400,000 ms. Invalid declarations return `400 invalid_request`.

### Write a useful tool description

Describe when the Agent should call the tool, what input it accepts, and what it returns.
For an operation that changes data, state the effect explicitly. Keep the description focused
on choosing the tool; put business rules and authorization in your application.

The schema guides the model's arguments. Validate the received input before executing it,
and check access using your application's trusted user context.

### Execute and return a result

The requested event is `agent.custom_tool_use`. The TypeScript `customToolUse()` helper and
Python `custom_tool_use()` helper expose its `callId`, name, input, and timeout:

::: code-group

```ts [TypeScript]
import { customToolUse } from '@zoowork-ai/sdk'

const call = customToolUse(ev)
if (call?.phase === 'requested') {
  const price = await pricing.lookup(call.input?.sku)
  await client.resolveCustomToolCall(agentId, call.callId, {
    content: [{ type: 'json', value: price }],
    resolvedBy: 'pricing-service',
  })
}
```

```python [Python]
from zoowork import custom_tool_use

call = custom_tool_use(event)
if call is not None and call.phase == "requested":
    price = await pricing.lookup(call.input["sku"] if call.input else None)
    await client.resolve_custom_tool_call(
        agent_id,
        call.call_id,
        content=[{"type": "json", "value": price}],
        resolved_by="pricing-service",
    )
```

:::

`listCustomToolCalls(agentId, { status: 'pending' })` and
`list_custom_tool_calls(agent_id, status="pending")` recover pending work after an
application restart. `pending` is the only list filter.

The Session API is the other result path: post a `user.custom_tool_result` event with
`custom_tool_use_id` (or `call_id`), `content`, optional `is_error`, and a stable
`idempotency_key`. Result content contains 1–16 text, JSON, or base64 image blocks. Text is
limited to 256 KiB total; one image to 4 MiB of base64; all blocks together to 8 MiB. Images
accept PNG, JPEG, GIF, or WebP.

While waiting, `run_status` is `awaiting_approval`. Check
`pending_custom_tool_calls` rather than assuming that status means a normal approval. A
pending REST resolution returns `202` with `signaled: true`; the row remains pending until
the run consumes it. An already completed, timed-out, or cancelled call returns `200` with
`signaled: false`. Unknown calls return 404, another Agent's call returns 403, and a stopped run
returns 409. If result signaling is not configured in the current environment, the endpoint
returns 501.

## Media tools

When their models and services are available, the Agent can call `pdf` and `image` to inspect
files. These are tool arguments used within the Agent loop, not SDK methods or fields accepted
by `user.message`.

| Tool | Input and limits |
|---|---|
| `pdf` | Accepts `pdf` or `pdfs`. At most 10 files, 30 MiB per file and 30 MiB total. Requires `prompt`, except with `find`. Optional `pages`, `find`, `mode` (`native` or `text`), `password`, and `maxTokens` (default 16384). |
| `image` | Accepts `image` or `images`, with an optional `prompt`. At most 20 PNG, JPEG, GIF, or WebP images, 10 MiB per image and 25 MiB total. `maxImages` and `maxBytesMb` can only lower those limits. |

For a long document, call `pdf` with `find` first. It takes literal keywords separated by `|`
and returns the pages that contain them, without a model call. Then call `pdf` with `pages`, such
as `"1,3,5-7"`; one call selects at most 50 pages across its PDFs. Without `pages`, the PDFs
in one call can have at most 50 pages in total when they are sent as PDF.

The tool sends the selected pages to the model as PDF when they total at most 10 MiB. It
extracts text instead, at most 512 KiB per file, when `mode` is `text`, when `password` is set,
when the selection is larger than 10 MiB, or when the configured model does not accept PDF
input. Text extraction can lose visual layout and may not recover scanned content.

The loaders accept `/workspace` paths, data URLs, HTTP(S) URLs, and owned artifact references
from the current Session. Session messages carry text only, so to give the Agent a local file,
[upload it into `/workspace`](./files.md#send-a-file-to-the-agent) and name its path.

`model.input: ['image']` declares that the primary model reads images itself. That is separate
from the `image` tool and image generation. `imageModel` and `pdfModel` are not configurable
fields in the typed `AgentResource`; see [Models](../reference/models.md).

## Media generation tools {#media-generation-tools}

The Agent can generate images, video, and speech with built-in tools. You do not need a custom
tool or your own model key for this. Ask for the result in the Session message, or describe in
the persona documents when the Agent should use these tools; the Agent decides when to call them.

| Tool | What it does | Main arguments |
|---|---|---|
| `image_generate` | Generate or edit images. Runs in the background. | `prompt`, `model`, `image` or `images` as references for an edit, `size`, `aspectRatio`, `resolution`, `quality`, `outputFormat`, `background`, `count`, `save`. |
| `video_generate` | Generate one video per call. Runs in the background. | `prompt`, `model`, `mode` (`text_to_video`, `image_to_video`, or `reference_to_video`), `references` (image references with role `first_frame` or `reference`), `durationSeconds`, `aspectRatio`, `resolution`, `generateAudio`, `seed`, `save`. |
| `tts` | Turn text into speech. Returns when the audio is ready. | `text`, `voice`, `speed`, `instructions` for style and tone. |
| `tts_voices` | List the voices `tts` can use. | None. |

Available models and parameter ranges differ by deployment and change over time, so do not
hard-code them. `image_generate` and `video_generate` called with `action: "list"` return the
current models, modes, parameter ranges, and defaults. Without `model`, the tool uses the
deployment default. To use a specific model, name it in the message or persona documents, and
the Agent passes it as `model`. Unsupported parameters are rejected before generation starts.
A provider's safety rejection is final; do not ask the Agent to retry the same request.

`image_generate` and `video_generate` start a background task and return at once. The result
comes back to the conversation when the task completes, and the Agent normally waits for it
before its final reply. With `save` (`directory` under `/workspace`, optional `fileName` and
`overwrite`), the tool also writes the result into the workspace; set it only when you want the
file there.

### Download generated files

Each generated file produces an `attachment.created` event. Read `toolName`, `toolCallId`,
`fileName`, `mimeType`, and `size` from its payload, and treat the other payload fields as
internal. Do not infer files from the Agent's reply text.

Read each file with the event's `id` followed by `:0`; each `attachment.created` event carries
one file.

::: code-group

```ts [TypeScript]
import { writeFile } from 'node:fs/promises'
import { basename } from 'node:path'

const events = await client.listAllEvents(agentId, sessionId, { types: ['attachment.created'] })
for (const ev of events) {
  if (!ev.id) continue
  const data = await client.readConversationAttachment(agentId, sessionId, `${ev.id}:0`)
  await writeFile(basename(String(ev.payload.fileName)), data)
}
```

```python [Python]
from pathlib import Path

events = await client.list_all_events(agent_id, session_id, types=["attachment.created"])
for event in events:
    if not event.id:
        continue
    data = await client.read_conversation_attachment(agent_id, session_id, f"{event.id}:0")
    Path(Path(event.payload["fileName"]).name).write_bytes(data)
```

```go [Go]
// Imports: os, path/filepath, zoowork "github.com/SerendipityOneInc/zoowork-sdk-go"
events, err := client.ListAllEvents(ctx, agentID, sessionID, zoowork.ListAllEventsOptions{
    Types: []string{"attachment.created"},
})
if err != nil {
    return err
}
for _, event := range events {
    if event.ID == "" {
        continue
    }
    data, err := client.ReadConversationAttachment(ctx, agentID, sessionID, event.ID+":0")
    if err != nil {
        return err
    }
    name, _ := event.Payload["fileName"].(string)
    if err := os.WriteFile(filepath.Base(name), data, 0o600); err != nil {
        return err
    }
}
```

```bash [curl]
EVENT_ID='event-id-from-attachment.created'
download=$(curl -sS --fail-with-body \
  "$ZOOWORK_BASE_URL/agents/$AGENT_ID/conversations/$SESSION_ID/attachments/$EVENT_ID:0/download" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY")
FILE_URL=$(jq -er '.url' <<<"$download")
curl -L -sS --fail-with-body "$FILE_URL" --output generated-file
```

:::

`readConversationAttachment` (`read_conversation_attachment` in Python,
`ReadConversationAttachment` in Go) works for every Session. It requests a short-lived download
URL and downloads the file without your API key. A Session created with `isolation: "session"`
returns no URL, so the SDK reads the file through the API instead. To process a large file in
chunks, use `streamConversationAttachment` (`stream_conversation_attachment`,
`StreamConversationAttachment`).

To hand the file to a browser, request only the URL with `getConversationAttachmentUrl`
(`get_conversation_attachment_url`, `GetConversationAttachmentURL`). It returns `{url}`. Treat
the URL as a bearer credential. In a Session created with `isolation: "session"`, it fails with
`409 attachment_stream_required`.

Over HTTP, `GET .../attachments/{id}/download` returns `{url}`, as in the curl example. In an
isolated Session it returns `409 attachment_stream_required`; request
`.../attachments/{id}/content` with your API key instead, which returns the file content.

A `video_generate` result is also published as an Artifact of the Session. Download a video
with `listArtifacts` and `downloadArtifact`; see [Files and artifacts](./files.md).

Your own image or speech provider, with your own key, belongs in a
[custom tool](#application-executed-custom-tools) that your backend executes. Keep that key in
your backend, not in the sandbox.

## Observe tool calls

The event stream records tools the Agent actually called; it is not an inventory of every
available tool. For one outstanding turn in an existing Session, resume from its saved cursor
and pair call phases by id. See [cursor recovery](./events.md#existing-session-without-a-saved-cursor)
if the checkpoint is missing:

One tool call produces a sequence of `agent.tool` events that share a `toolCallId`, one per
phase: `start`, `end`, and `blocked`. `blocked` ends a call without execution; the event payload's `deniedReason` distinguishes policy denial, approval denial/timeout/cancellation, or interruption. Approval waits use `agent.approval` / `requested`. Pair events by `toolCallId`, not by
adjacency. When the model issues several calls concurrently, their events interleave. What
each phase carries is in [Events and streaming](./events.md).

```ts
import { toolCall, isRunFinished } from '@zoowork-ai/sdk'

const pending = new Map<string, string>()

// savedCursor is the last processed cursor for this Session.
for await (const ev of client.streamEvents(agentId, sessionId, { cursor: savedCursor })) {
  const call = toolCall(ev)
  if (call?.phase === 'start') pending.set(call.toolCallId, call.toolName)
  if (call?.phase === 'blocked') {
    console.log(call.toolName + ' blocked before execution', ev.payload.deniedReason)
    pending.delete(call.toolCallId)
  }
  if (call?.phase === 'end') {
    const name = pending.get(call.toolCallId) ?? call.toolName
    console.log(`${name} ${call.isError ? 'FAILED' : 'ok'}: ${call.resultPreview ?? ''}`)
    pending.delete(call.toolCallId)
  }
  if (isRunFinished(ev)) break
}
```

To audit a session after the fact, filter the REST read instead:

```ts
const toolEvents = await client.listAllEvents(agentId, sessionId, { types: ['agent.tool'] })
```

::: warning `listEvents` returns one page
`listEvents` answers a single page - 100 events by default, 500 at most - and a long session
truncates silently: there is no error, no `has_more`, and no total. `listAllEvents` walks the
cursor for you. See [Events and streaming](./events.md).
:::

## Tool results and run outcomes

A run can succeed after the model handles a tool error. Read `isError` for the tool result
and `runOutcome()` for the final run status. A later model or runtime failure can still make
the run fail.

Keep results focused on the task. Large tool output can be truncated; do not assume the model
receives an entire index or document collection. For retrieval, return a small set of relevant
passages with source identifiers. See [Connect a knowledge base](./retrieval.md).

## Related

- [MCP servers](./mcp.md) - connect tools that run on remote MCP infrastructure.
- [Permission policies](./permissions.md) - choose which tool calls require approval.
- [Connect a knowledge base](./retrieval.md) - connect your own document search or knowledge service.
- [Events and streaming](./events.md) - the event vocabulary, the opaque resume cursor, and
  `run.finished`.
- [Skills](./skills.md) - packaged capabilities attached to an agent, which are a different
  mechanism from tools.
- [Environments](./environments.md) - what is installed in the sandbox the tools run in.
