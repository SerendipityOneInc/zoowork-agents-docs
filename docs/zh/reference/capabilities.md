---
description: 查看 API key 要求、工具可用性与当前公共 API 限制。
source: /en/reference/capabilities
source_hash: ee4ed93b614f6f6d648fed150e343f21fea9e701a2573593375057fc05b32dd5
---

# 可用性与限制

可用功能取决于 key 的资源范围、已启用的工具和服务配置。下表列出了各项功能的指南与使用条件。

## 找到对应指南

| 任务 | 指南 | 主要条件 |
|---|---|---|
| 获取 key 并限定请求范围 | [Authentication](../get-started/authentication.md) | 在 Platform 创建 key；请求限定为 key owner 与 Project。 |
| 配置 Agent 工具和审批 | [Tools](../build/tools.md)、[权限策略](../build/permissions.md) | deployment 提供的工具和应用业务授权是不同层次。 |
| 检索私有知识 | [Retrieval](../build/retrieval.md) | 应用或 MCP 服务负责检索和数据权限。 |
| 复用任务指令 | [Skills](../build/skills.md) | 配置可见的 Skill assignment；在支持的部署上，按 key 的 registry 写权限上传和发布版本。 |
| 自定义 sandbox | [Environments](../build/environments.md)、[Cloud 参考](../build/cloud-sandbox-reference.md) | Platform key 不能管理 Environment。 |
| 发送、生成并获取文件 | [文件与产物](../build/files.md) | 把输入文件上传到 `/workspace`。让 Agent 把输出发布为 Artifact，再下载结果。 |
| 保存结构化数据 | [Agent Database](../build/data-storage.md) | 通过 Session 使用 `agent_db`；production 只读 viewer 当前不可用。 |
| 保存 Agent memory | [Memory](../build/memory.md) | 工具必须已启用且可用，不承诺每个新 turn 自动 recall。 |
| 在一个 Agent 内分隔用户 | [每用户一个 Agent](../build/per-user-agents.md) | `isolation: "session"` 分隔 workspace、Memory 和 Artifact；不分隔 Agent Database 和 Agent owner 的 credential。 |
| 为 MCP Server 提供 credential（每用户或所有 Session 共用） | [Vault（beta）](../build/vault.md) | Beta。需要 Platform API key，以及 TypeScript SDK 0.15.0+ 或 Python SDK 0.10.0+。 |
| 继续或取消任务 | [Session 操作](../build/session-operations.md)、[Events](../build/events.md) | stream 断开不会取消 run。 |
| 接收服务器通知 | [Webhooks](../build/webhooks.md) | 需要服务配置和签名验证。 |
| 创建周期任务 | [Schedules](../build/schedules.md) | Outcome evaluation 限于文档所述的 scheduled agentTurn 流程。 |
| 查看消耗和余额 | [Usage](./usage.md) | Platform key 只查自己的 Usage；任意 key 都能读取组织共享余额。两者都不是 budget cap。 |
| 分享和安装 Build Agent | [分享与安装 Agent](../build/agent-sharing.md) | 发布方和安装方使用 Project API key。安装方运行只读副本并确认更新。 |
| 嵌入 Agent 制作的应用 | [Agent Apps](../build/agent-apps.md) | 组织需启用 Apps。后端使用 Project API key 签发观看会话。 |
