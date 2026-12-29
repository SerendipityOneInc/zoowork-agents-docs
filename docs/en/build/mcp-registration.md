---
description: Register an MCP server once for a Project, enable it, reference it from Agents, and query its call volume and errors.
---

# Register MCP servers

Register an MCP server when several Agents in a Project share it, or when you want to turn it on
and off in one place and see how often it is called. The registration belongs to the Project of
the API key that created it. Agents refer to it by `server_id`.

For a server that only one Agent uses, or one that needs a credential, declare it
[directly on the Agent](./mcp.md) instead.

| | Declared on the Agent | Registered in the Project |
|---|---|---|
| Configuration | `name` and `url` in each Agent's `mcp` array | One registration, referenced by `server_id` |
| Credentials | [Vault (beta)](./vault.md) | Not supported; the server must accept unauthenticated requests |
| Protocol | Streamable HTTP or SSE, including older MCP versions | Streamable HTTP with stateless MCP `2026-07-28` |
| Tools | Read from the server, narrowed with `toolFilter` | You declare every tool; enabling checks the list |
| Turn off for every Agent | Update each Agent | Disable the registration |
| Usage query | Not available | [Calls, errors, and latency](#query-usage) |

Registration requires a Platform API key and TypeScript SDK `0.23.0`, Python SDK `0.18.0`, or Go
SDK `0.5.0` or later for everything on this page. Examples reuse the client from
[Quickstart](../get-started/quickstart.md). Python calls run inside an async function. For curl,
complete the environment setup in [Authentication](../get-started/authentication.md).

## Server requirements

- The URL uses HTTPS and a public domain name. IP addresses, private or internal hosts, embedded
  credentials, query strings, and fragments are rejected.
- The server answers directly. Redirects are not followed.
- The server supports MCP `2026-07-28` and does not issue an `Mcp-Session-Id`.

## Create a registration

List **every** tool the server offers. Set `access` to `read` or `write`. A write tool must also
set `confirmation`; for a read tool it defaults to `false`.

::: code-group

```ts [TypeScript]
const server = await client.mcpServers.create({
  display_name: 'Pricing',
  upstream: { url: 'https://mcp.example.com/pricing' },
  tools: [
    { name: 'quote', access: 'read' },
    { name: 'update_price', access: 'write', confirmation: true },
  ],
})
```

```python [Python]
server = await client.mcp_servers.create({
    "display_name": "Pricing",
    "upstream": {"url": "https://mcp.example.com/pricing"},
    "tools": [
        {"name": "quote", "access": "read"},
        {"name": "update_price", "access": "write", "confirmation": True},
    ],
})
```

```bash [curl]
curl -sS --fail-with-body -X POST "$ZOOWORK_BASE_URL/mcp/servers" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "display_name": "Pricing",
    "upstream": { "url": "https://mcp.example.com/pricing" },
    "tools": [
      { "name": "quote", "access": "read" },
      { "name": "update_price", "access": "write", "confirmation": true }
    ]
  }'
```

:::

The response is `201` with a `server_id`, `status: "draft"`, and `revision: 1`. A draft cannot be
used by an Agent until you enable it.

| Field | Rule |
|---|---|
| `display_name` | Required, 1–120 characters. |
| `description` | Optional, up to 1,000 characters. |
| `upstream.url` | Required, up to 2,048 characters. |
| `tools` | 1–128 entries with unique names. A name has 1–44 ASCII letters, digits, `_`, or `-`. |
| `reason` | Optional, 1–240 characters. Recorded in the audit events. |

With `confirmation: true`, every call to that tool waits for [approval](./permissions.md). An
Agent's own permission settings cannot remove this requirement.

## Enable it

Every change after creation sends the current `revision`. A stale value returns
`409 revision_conflict`; read the registration again before retrying.

Enabling is asynchronous. The call returns `202` with `enable_pending: true` while ZooWork connects
to the server and compares its tools with your list. Poll until `enable_pending` is `false`:

::: code-group

```ts [TypeScript]
let current = await client.mcpServers.enable(server.server_id, { revision: server.revision })
while (current.enable_pending) {
  await new Promise((resolve) => setTimeout(resolve, 2000))
  current = await client.mcpServers.get(server.server_id)
}
if (current.status !== 'active') throw new Error(current.last_error?.detail)
```

```python [Python]
import asyncio

current = await client.mcp_servers.enable(
    server["server_id"], {"revision": server["revision"]}
)
while current["enable_pending"]:
    await asyncio.sleep(2)
    current = await client.mcp_servers.get(server["server_id"])
if current["status"] != "active":
    raise RuntimeError(current["last_error"])
```

```bash [curl]
curl -sS --fail-with-body -X POST "$ZOOWORK_BASE_URL/mcp/servers/$SERVER_ID:enable" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "revision": 1 }'

curl -sS --fail-with-body "$ZOOWORK_BASE_URL/mcp/servers/$SERVER_ID" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY"
```

:::

On success, `status` is `active`. On failure it stays `draft`, and `last_error` has a `code`, a
`detail`, and whether the error is `retryable`:

| `last_error.code` | What to do |
|---|---|
| `destination_not_allowed` | Use a public HTTPS URL that does not redirect. |
| `tls_invalid` | Fix the server's TLS certificate. |
| `protocol_invalid` | Support stateless MCP `2026-07-28` on the server. |
| `tool_manifest_mismatch` | Make `tools` match the server's tools exactly. [Compare them](#change-a-registration) first. |
| `active_server_quota_exceeded` | Disable a registration you no longer need. |
| `upstream_unavailable`, `dependency_unavailable` | Wait, then enable again. |

## Use it in an Agent

Add a `registered` entry to the Agent's `mcp` array. The array is replaced as a whole on update,
so include the servers you want to keep.

::: code-group

```ts [TypeScript]
await client.updateAgent(agentId, {
  mcp: [{ type: 'registered', server_id: server.server_id }],
})
```

```python [Python]
await client.update_agent(agent_id, {
    "mcp": [{"type": "registered", "server_id": server["server_id"]}],
})
```

:::

The entry also accepts `exposure`, `permission`, and `tools`, which work as they do for a
[directly declared server](./mcp.md). It does not accept `toolFilter`, `context`, or `auth`. An
Agent can have up to 16 MCP servers of both kinds, and can reference each registration once.

The registration must be `active` when you save the Agent; otherwise the request returns
`400 mcp_server_inactive`. When you read the Agent, `registered_mcp_status` shows whether each
referenced registration is `active` or `inactive`.

## Change a registration

If the server's tools change, compare them with your list. `refreshTools` / `refresh_tools` returns
the names `added` and `removed` on the server and changes nothing itself. Then update the
registration:

::: code-group

```ts [TypeScript]
const diff = await client.mcpServers.refreshTools(current.server_id, {
  revision: current.revision,
})

const updated = await client.mcpServers.update(current.server_id, {
  revision: diff.revision,
  tools: [
    { name: 'quote', access: 'read' },
    { name: 'inventory', access: 'read' },
  ],
})
```

```python [Python]
diff = await client.mcp_servers.refresh_tools(
    current["server_id"], {"revision": current["revision"]}
)

updated = await client.mcp_servers.update(
    current["server_id"],
    {
        "revision": diff["revision"],
        "tools": [
            {"name": "quote", "access": "read"},
            {"name": "inventory", "access": "read"},
        ],
    },
)
```

:::

::: warning Changing the URL or tools stops the server
Changing `upstream` or `tools` moves an active registration back to `draft`. Agents cannot call it
until you enable it again. Changing only `display_name` or `description` does not affect its status.
:::

| Operation | Allowed when | Result |
|---|---|---|
| Disable | `active`, or `draft` with enabling in progress | `disabled`; cancels an enable in progress. |
| Enable | `draft` or `disabled` | `active` after the check succeeds. |
| Retire (`DELETE`) | `draft` or `disabled` | `retired`. This cannot be undone. |

Disabling normally reaches running Agents within a minute. An operation that the current status does
not allow returns `409 invalid_state`. Read `auditEvents` / `audit_events` for the history of
changes, newest first.

## HTTP endpoints

Paths are relative to `$ZOOWORK_BASE_URL`. The Go SDK's methods are listed in the
[Go SDK reference](../reference/go-sdk.md#client-methods).

| Request | SDK method |
|---|---|
| `POST /mcp/servers` | `create` |
| `GET /mcp/servers` | `list`; filter with `status`, page with `cursor` and `limit` (up to 100) |
| `GET /mcp/servers/{server_id}` | `get` |
| `PATCH /mcp/servers/{server_id}` | `update` |
| `POST /mcp/servers/{server_id}:refresh_tools` | `refreshTools` / `refresh_tools` |
| `POST /mcp/servers/{server_id}:enable` | `enable` |
| `POST /mcp/servers/{server_id}:disable` | `disable` |
| `DELETE /mcp/servers/{server_id}` | `retire`; send `revision` and `reason` as query parameters |
| `GET /mcp/servers/{server_id}/audit_events` | `auditEvents` / `audit_events` |
| `GET /mcp/usage` | `usage` |

Writes accept an `Idempotency-Key` header, or the matching SDK argument. Reusing a key with a
different request returns `409 idempotency_conflict`.

## Query usage

Usage covers tool calls to the Project's registered servers, from Agents and from scripts running
in their sandboxes. Servers declared directly on an Agent are not included.

::: code-group

```ts [TypeScript]
const usage = await client.mcpServers.usage({
  startDate: '2027-01-01',
  endDate: '2027-01-31',
  groupBy: 'tool',
})
```

```python [Python]
usage = await client.mcp_servers.usage(
    start_date="2027-01-01",
    end_date="2027-01-31",
    group_by="tool",
)
```

```bash [curl]
curl -sS --fail-with-body --get "$ZOOWORK_BASE_URL/mcp/usage" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY" \
  --data-urlencode 'start_date=2027-01-01' \
  --data-urlencode 'end_date=2027-01-31' \
  --data-urlencode 'group_by=tool'
```

:::

| Parameter | Meaning |
|---|---|
| `start_date`, `end_date` | UTC dates, both included. The default is the last 30 days; the maximum is 90 days. |
| `server_id`, `agent_id` | Limit the result to one registration or one Agent. |
| `group_by` | `day` (default), `server`, `tool`, or `agent`. |

The response has a `total` and one entry in `items` per group. Each has `calls`, `errors`,
`avg_duration_ms`, and `p95_duration_ms`; the durations are `null` when there are no calls.
`errors` counts calls that failed over HTTP and calls whose MCP result has `isError: true`.

- Days without calls are omitted. Other groupings are sorted by number of calls.
- `items` has at most 1,000 entries. When `truncated` is `true`, `total` still covers every call.
- Recent calls can take a few minutes to appear.
- Calls from sandbox scripts are included from December 29, 2026.
- Use these numbers for monitoring, not billing. For charges, see [Usage](../reference/usage.md).

## Related

- [MCP servers](./mcp.md) - declare a server directly on an Agent.
- [Permission policies](./permissions.md) - decide which MCP calls require approval.
- [Vault (beta)](./vault.md) - give directly declared servers a credential.
