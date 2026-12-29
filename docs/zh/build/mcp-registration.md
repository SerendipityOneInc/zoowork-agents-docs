---
title: 登记 MCP Server
description: 在 Project 里登记一次 MCP Server，启用后供多个 Agent 引用，并查询调用次数和错误。
source: /en/build/mcp-registration
source_hash: fb7d1638cb6b15dfbf0eb059709c99d79b7f455bcbe1c1d215324e438bc43efb
---

# 登记 MCP Server

如果一个 Project 里有多个 Agent 共用同一个 MCP Server，或者你想在一个地方统一启停、查看调用量，
就把它登记到 Project。登记归创建它的 API key 所在的 Project 所有，Agent 通过 `server_id` 引用。

如果只有一个 Agent 使用，或者 Server 需要 credential，请[直接在 Agent 上声明](./mcp.md)。

| | 在 Agent 上声明 | 登记到 Project |
|---|---|---|
| 配置 | 每个 Agent 的 `mcp` 数组里写 `name` 和 `url` | 登记一次，用 `server_id` 引用 |
| Credential | [Vault（beta）](./vault.md) | 不支持；Server 必须接受免鉴权请求 |
| 协议 | Streamable HTTP 或 SSE，兼容旧版 MCP | Streamable HTTP，无状态 MCP `2026-07-28` |
| 工具 | 从 Server 读取，用 `toolFilter` 缩小范围 | 由你列出全部工具，启用时核对 |
| 对所有 Agent 停用 | 逐个更新 Agent | 停用这条登记 |
| 用量查询 | 不提供 | [调用次数、错误和耗时](#查询用量) |

登记需要 Platform API key。使用本页全部功能需要 TypeScript SDK `0.23.0`、Python SDK `0.18.0` 或
Go SDK `0.5.0` 及以上版本。示例复用[快速开始](../get-started/quickstart.md)中的 client。
Python 调用在 async 函数中运行。curl 先完成[鉴权](../get-started/authentication.md)中的环境变量设置。

## 对 Server 的要求

- URL 使用 HTTPS 和公网域名。IP 地址、私有或内部主机名、URL 里的用户名密码、query string 和 fragment 都会被拒绝。
- Server 直接响应请求；平台不跟随 redirect。
- Server 支持 MCP `2026-07-28`，并且不返回 `Mcp-Session-Id`。

## 创建登记

列出 Server 提供的**全部**工具，`access` 填 `read` 或 `write`。写工具必须同时写明 `confirmation`；
读工具省略时为 `false`。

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

返回 `201`，包含 `server_id`、`status: "draft"` 和 `revision: 1`。`draft` 状态的登记要先启用，Agent 才能使用。

| 字段 | 规则 |
|---|---|
| `display_name` | 必填，1–120 个字符。 |
| `description` | 可选，最多 1,000 个字符。 |
| `upstream.url` | 必填，最多 2,048 个字符。 |
| `tools` | 1–128 项，名称不能重复。名称为 1–44 个 ASCII 字母、数字、`_` 或 `-`。 |
| `reason` | 可选，1–240 个字符，会写入审计事件。 |

设为 `confirmation: true` 的工具，每次调用都要等待[审批](./permissions.md)。Agent 自己的权限设置不能取消这个要求。

## 启用

创建之后的每次变更都要带上当前的 `revision`。值已过期时返回 `409 revision_conflict`，重新读取登记后再重试。

启用是异步的。调用返回 `202` 和 `enable_pending: true`，同时 ZooWork 连接 Server，把它的工具和你列出的工具做比对。
轮询到 `enable_pending` 变为 `false`：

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

成功后 `status` 为 `active`。失败时保持 `draft`，`last_error` 给出 `code`、`detail`，以及是否可以重试（`retryable`）：

| `last_error.code` | 处理办法 |
|---|---|
| `destination_not_allowed` | 换成不会 redirect 的公网 HTTPS URL。 |
| `tls_invalid` | 修复 Server 的 TLS 证书。 |
| `protocol_invalid` | 让 Server 支持无状态 MCP `2026-07-28`。 |
| `tool_manifest_mismatch` | 让 `tools` 和 Server 的工具完全一致，可以先[比对](#修改登记)。 |
| `active_server_quota_exceeded` | 停用不再需要的登记。 |
| `upstream_unavailable`、`dependency_unavailable` | 稍后重新启用。 |

## 在 Agent 中使用

在 Agent 的 `mcp` 数组里加一个 `registered` 条目。更新时整个数组会被替换，所以要保留的 Server 也要一起写上。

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

这个条目还可以设置 `exposure`、`permission` 和 `tools`，用法与[直接声明的 Server](./mcp.md) 相同；
不接受 `toolFilter`、`context` 和 `auth`。一个 Agent 两种方式合计最多 16 个 MCP Server，同一条登记只能引用一次。

保存 Agent 时登记必须是 `active`，否则返回 `400 mcp_server_inactive`。读取 Agent 时，
`registered_mcp_status` 会显示每条被引用的登记是 `active` 还是 `inactive`。

## 修改登记

Server 的工具有变化时，先和登记的列表比对。`refreshTools` / `refresh_tools` 返回 Server 上新增（`added`）和
移除（`removed`）的工具名，本身不做任何修改。然后更新登记：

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

::: warning 修改 URL 或工具会停止使用
修改 `upstream` 或 `tools` 会让 `active` 的登记回到 `draft`，重新启用之前 Agent 不能调用它。
只改 `display_name` 或 `description` 不影响状态。
:::

| 操作 | 允许的状态 | 结果 |
|---|---|---|
| 停用 | `active`，或正在启用的 `draft` | 变为 `disabled`，并取消正在进行的启用。 |
| 启用 | `draft` 或 `disabled` | 核对通过后变为 `active`。 |
| 退役（`DELETE`） | `draft` 或 `disabled` | 变为 `retired`，不可恢复。 |

停用通常在一分钟内对运行中的 Agent 生效。当前状态不允许的操作返回 `409 invalid_state`。
变更历史用 `auditEvents` / `audit_events` 读取，最新的在前。

## HTTP endpoint

路径相对于 `$ZOOWORK_BASE_URL`。Go SDK 的方法见 [Go SDK 参考](../reference/go-sdk.md#client-方法)。

| 请求 | SDK 方法 |
|---|---|
| `POST /mcp/servers` | `create` |
| `GET /mcp/servers` | `list`；用 `status` 过滤，用 `cursor` 和 `limit`（最大 100）翻页 |
| `GET /mcp/servers/{server_id}` | `get` |
| `PATCH /mcp/servers/{server_id}` | `update` |
| `POST /mcp/servers/{server_id}:refresh_tools` | `refreshTools` / `refresh_tools` |
| `POST /mcp/servers/{server_id}:enable` | `enable` |
| `POST /mcp/servers/{server_id}:disable` | `disable` |
| `DELETE /mcp/servers/{server_id}` | `retire`；`revision` 和 `reason` 放在 query 参数里 |
| `GET /mcp/servers/{server_id}/audit_events` | `auditEvents` / `audit_events` |
| `GET /mcp/usage` | `usage` |

写操作可以带 `Idempotency-Key` 请求头，或使用 SDK 对应的参数。同一个 key 用于不同请求时返回 `409 idempotency_conflict`。

## 查询用量

用量包含对本 Project 已登记 Server 的工具调用，来自 Agent 和沙箱里的脚本。直接在 Agent 上声明的 Server 不计入。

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

| 参数 | 含义 |
|---|---|
| `start_date`、`end_date` | UTC 日期，首尾都包含。默认最近 30 天，最长 90 天。 |
| `server_id`、`agent_id` | 只看某一条登记或某一个 Agent。 |
| `group_by` | `day`（默认）、`server`、`tool` 或 `agent`。 |

响应包含一个 `total`，以及 `items` 里每组一条的数据。每条都有 `calls`、`errors`、`avg_duration_ms` 和
`p95_duration_ms`；没有调用时耗时为 `null`。`errors` 包含 HTTP 失败的调用，以及 MCP 结果带 `isError: true` 的调用。

- 没有调用的日期不返回；其他分组按调用次数排序。
- `items` 最多 1,000 条。`truncated` 为 `true` 时，`total` 仍包含全部调用。
- 最近的调用可能要过几分钟才能查到。
- 沙箱脚本的调用从 2026 年 12 月 29 日起计入。
- 这些数字用于监控，不用于计费。费用请看 [Usage](../reference/usage.md)。

## 相关

- [MCP Server](./mcp.md)：直接在 Agent 上声明 Server。
- [权限策略](./permissions.md)：决定哪些 MCP 调用需要审批。
- [Vault（beta）](./vault.md)：为直接声明的 Server 提供 credential。
