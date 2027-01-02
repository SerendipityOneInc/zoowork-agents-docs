---
description: Check API-key requirements, tool availability, and current public API limits.
---

# Availability and limits

Available features depend on your key's resource scope, enabled tools, and service configuration. Use the table below to find each guide and its requirements.

## Find the guide

| Task | Guide | Important condition |
|---|---|---|
| Get a key and scope requests | [Authentication](../get-started/authentication.md) | Create a key in Platform; requests are scoped to its owner and Project. |
| Configure Agent tools and approvals | [Tools](../build/tools.md), [Permissions](../build/permissions.md) | Deployment-provided tools and application authorization are separate. |
| Retrieve private knowledge | [Retrieval](../build/retrieval.md) | Your application or MCP service provides retrieval and data permissions. |
| Reuse task instructions | [Skills](../build/skills.md) | Assign visible Skills; on supporting deployments, upload and version Skills within the key's registry write scope. |
| Customize the sandbox | [Environments](../build/environments.md), [Cloud reference](../build/cloud-sandbox-reference.md) | Manage Environments within the key’s scope. Send image files inline. |
| Send, generate, and retrieve files | [Files and artifacts](../build/files.md) | Upload input files into `/workspace`. Ask the Agent to publish an output as an Artifact before downloading. |
| Store structured data | [Agent Database](../build/data-storage.md) | Use the `agent_db` tool through Sessions; the production read-only viewer is unavailable. |
| Save Agent memory | [Memory](../build/memory.md) | Tools must be enabled and available; no automatic recall on every new turn is promised. |
| Separate users within one Agent | [An agent per user](../build/per-user-agents.md) | `isolation: "session"` separates workspace, Memory, and Artifacts; it does not separate the Agent Database or the Agent owner's credentials. |
| Give MCP servers credentials, per user or shared by every Session | [Vault (beta)](../build/vault.md) | Beta. Requires a Platform API key and TypeScript SDK 0.15.0+ or Python SDK 0.10.0+. |
| Share an MCP server across a Project's Agents, turn it on or off, and query its calls | [Register MCP servers](../build/mcp-registration.md) | Requires a Platform API key. The server must accept unauthenticated requests. |
| Continue or cancel work | [Session operations](../build/session-operations.md), [Events](../build/events.md) | A stream disconnection does not cancel the run. |
| Receive server notifications | [Webhooks](../build/webhooks.md) | Service configuration and signature verification are required. |
| Schedule recurring tasks | [Schedules](../build/schedules.md) | Outcome evaluation is limited to the documented scheduled agentTurn flow. |
| Inspect consumption and balance | [Usage](./usage.md) | Platform key Usage is restricted to that key; any key can read the shared organization balance. Neither is a budget cap. |

