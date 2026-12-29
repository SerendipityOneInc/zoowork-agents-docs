---
description: 通过SDK或公共HTTP API查询Usage和组织余额，理解key scope、筛选与分页。
source: /en/reference/usage
source_hash: d516a1ef6517d24f4f53e19109ee51d56e0c489d99101bfb43a786fe907a9915
---

# Usage

在后端调用 `GET /usage` 查询消耗情况，并与应用运行的 Session 关联。Usage 用于观测，不会设置 Session budget，也不会在达到花费阈值时停止 run。

## 读取过去七天

完成[鉴权配置](../get-started/authentication.md)，请求聚合结果和单条记录：

```bash
curl -sS --fail-with-body --get "$ZOOWORK_BASE_URL/usage" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY" \
  --data-urlencode 'range=7d' \
  --data-urlencode 'group_by=session' \
  --data-urlencode 'view=both' \
  --data-urlencode 'timezone=UTC'
```

Usage 查询可以使用 `getUsage()` / `get_usage()` 或 HTTP。

Platform key 只能读取归属于自身的 Usage。省略 `api_key_id` 就查询这一 scope；传入其他 key 的 ID 会被拒绝。组织管理员使用 Platform 的 Usage 页面查看组织整体 Usage，包括共享 sandbox 成本。API key 不会继承 UI 的组织级权限。

Schedule 触发产生的用量归到创建该 Schedule 的 key，见 [Schedules](../build/schedules.md#usage-attribution)。

已登记 MCP Server 的调用次数见[查询用量](../build/mcp-registration.md#查询用量)。

## 金额与账户余额 {#amounts-and-account-balance}

Usage 用 `amount` 报告消耗金额，它是美元的十进制字符串，出现在 `totals`、每个 group 和每条 record 上。顶层的 `currency` 是 `"usd"`。

```json
{
  "currency": "usd",
  "totals": { "amount": "12.434", "requests": 94 },
  "groups": [{ "id": "<session-id>", "attribution": "exact", "amount": "1.00", "requests": 7 }]
}
```

示例省略了其他字段。`amount` 不会四舍五入到分：恰好是整分的金额保留两位小数（`"1.00"`），其他金额保留精确位数（`"12.434"`、`"0.01123"`）。对金额做加总或比较时，按十进制数计算，不要用浮点数。

计费、费用展示和对账请使用 `amount` 和 `currency`。同一响应里的 `credits` 已废弃（deprecated）：它是同一笔消耗的内部记账单位，不是货币金额，只为已经在读取它的集成继续返回。

Project key 的 Usage 只包含所选时间范围内归属于该 key 的消耗，不是 Organization 的剩余余额。其他 key、共享 sandbox 费用、充值和报表时间差都会影响对账，不能用某次余额直接减去这份结果来推算当前余额。剩余余额请用 [`GET /balance`](#read-the-organization-balance) 读取，组织范围的 Usage 请在 Platform 查看。

## 任务没有产出时的 Usage {#usage-without-task-output}

模型请求是否产生用量，不取决于后续工具调用是否获批或任务是否产出 Artifact。
读取 Skill 指令、规划命令、查询后台任务和解释拒绝，都可能需要模型请求。
拒绝工具调用会阻止这次调用执行，但不会退还已经发生的模型用量。

结合 Session 的 Usage 记录和工具事件，区分模型工作与实际执行的工具。
run 成功表示回合正常结束，所需产出应另行确认。
见[权限策略](../build/permissions.md#session-grants-and-timeouts)和[Session 操作](../build/session-operations.md)。

## 读取组织余额 {#read-the-organization-balance}

`GET /balance` 返回 key 所属组织的预付余额：

```bash
curl -sS --fail-with-body "$ZOOWORK_BASE_URL/balance" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY"
```

```json
{ "object": "balance", "available_amount": "11.34", "currency": "usd" }
```

::: code-group

```ts [TypeScript]
const balance = await client.getBalance()
```

```python [Python]
balance = await client.get_balance()
```

:::

SDK 方法需要包含它们的 SDK 版本。已安装的版本没有这个方法时，直接调用 HTTP endpoint。

- 组织内任意 Platform key 都能读取余额，包括 Project key。所有 Project 共用一笔余额，没有按 Project 区分的余额。
- `available_amount` 是两位小数的 USD 字符串，不是 credits。它和 Platform **Billing** 页面的 **Current balance** 是同一个数：已到账的充值减去当前计费周期内已上报的消耗，向下取整到分，最低为 `"0.00"`。因此 `"0.00"` 也可能表示组织已经透支。
- 充值完成后才计入余额。请求前不久上报的消耗可能还没有计入，所以不要把余额当作实时的花费上限。
- 响应不做缓存。请按适中的间隔轮询，不要在每次请求前都查一次。

| HTTP / code | 操作 |
|---|---|
| 403 / `balance.access_denied` | key 所属的组织或 owner 已不再有效；请使用有效组织的 key。 |
| 409 / `platform.billing_not_ready` | 完成组织的 billing 设置；这个 code 本身不表示余额不足。 |
| 409 / `platform.billing_account_conflict` | 组织的 billing 账户需要对账。请联系 ZooWork 支持，重试不能解决。 |
| 502 / `platform.billing_unavailable` | 稍后 backoff 重试，不要当作余额为零。 |
| 503 / `platform.billing_storage_unavailable` | 稍后 backoff 重试。 |

## 查询参数

| 参数 | 接受的值 | 默认值或行为 |
|---|---|---|
| `range` | `24h`、`7d`、`30d` | `24h` |
| `timezone` | 有效的 timezone 名称 | `UTC`，最多 100 个字符 |
| `group_by` | `session`、`api_key` | `session` |
| `view` | `groups`、`records`、`both` | `both` |
| `session_id` | Session ID | 可选，1–255 个字符 |
| `root_session_id` | Root Session ID | 可选，1–255 个字符 |
| `api_key_id` | API key ID | 可选，仍受调用 key 的权限限制 |
| `attribution` | `exact`、`shared`、`non_api`、`unattributed` | 可选的归属分类筛选，不扩大访问范围 |
| `page` | 1–1000 的整数 | `1` |
| `per_page` | 1–100 的整数 | `50` |
| `as_of` | 带 timezone 的 timestamp | 可选的查询边界 |
| `snapshot` | 32 个小写十六进制字符 | 可选的分页状态 |
| `cursor` | 不透明字符串，最多 256 个字符 | 可选的分页状态 |

继续查询时，将筛选条件与返回的分页状态一起保留，不要自己构造 cursor 或 snapshot。遇到 `usage.snapshot_expired`，发起新查询，不再使用已过期的状态。

## 处理查询失败

| HTTP / code | 操作 |
|---|---|
| 400 / `usage.invalid_query` | 修正无效 timezone 等查询错误。 |
| 422 / 无业务 type | 修正参数校验错误，例如 `range=1y` 或 `per_page=1000`。响应为 `detail` 数组，SDK 的 `type` 可能缺失；不要原样重试。 |
| 403 / `usage.access_denied` | 只查询 key scope 内的 Usage。 |
| 409 / `usage.snapshot_expired` | 使用新的分页状态重新查询。 |
| 409 / `platform.billing_not_ready` | 完成组织的 billing 设置；这个 code 本身不表示余额不足。 |
| 429 / `usage.busy` | 对读取请求做 backoff 后重试。 |
| 503 / `usage.unavailable` | 稍后重试，不要把不可用或不完整的结果当作零消耗。 |

认证失败和安全重试规则见[错误与重试](./errors.md)。定时工作见 [Schedules](../build/schedules.md)，run 状态见 [Session 操作](../build/session-operations.md)。它们都不提供服务端强制执行的花费上限。

## SDK 调用

::: code-group

```ts [TypeScript]
const usage = await client.getUsage({ range: '7d', groupBy: 'session', view: 'both', perPage: 50 })
```

```python [Python]
usage = await client.get_usage(range="7d", group_by="session", view="both", per_page=50)
```

:::

方法参数遵循对应语言的命名；响应保留 API 字段名。snapshot 和 cursor 原样传回，查询受当前 Key scope 限制。
