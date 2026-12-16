---
lang: zh-CN
description: 发布 Build Agent，在另一个 Project 安装只读副本，并由安装方确认更新。
source: /en/build/agent-sharing
source_hash: 9e41ce23f059c6fc68dec5a3972a031a737ebe60545f7588550999f9499ceb99
---

# 分享与安装 Agent

发布方和安装方都使用 [Project API key](../get-started/authentication.md)。发布方分享
Platform Build Agent 的一个修订，安装方在自己的 Project 创建副本，并用新的 `agent_id`
[启动 Session](./sessions.md)。副本的 Agent 定义只读，运行产生的费用由安装方承担。

## 发布并创建分享链接 {#publish-and-share}

用 `getBuild` 读取 Agent 的 Build。发布前先应用最近保存的修订。修订必须能够在安装方
Project 重建。请使用随 Agent 源文件一起发布或全局可用的 Skill，以及能从源文件重建的
Environment。调用 `publishBuild`，
将 `effective_revision_id` 作为 `revision_id`，当前的 `shared_revision_id` 作为
`expected_shared_revision_id`。首次发布时，预期的共享修订传 null。如果共享修订已变更，
重新读取 Build，再决定要发布哪个修订。

```ts
const build = await publisher.getBuild(agentId)
if (build.effective_revision_id === null) {
  throw new Error('Apply the Build revision before publishing')
}

await publisher.publishBuild(agentId, {
  revision_id: build.effective_revision_id,
  expected_shared_revision_id: build.shared_revision_id ?? null,
})
const link = await publisher.createShareLink(agentId, createLinkOperationId)
```

返回的 `token` 是安装凭据，只交给指定接收方，避免记入日志。只有首次创建时才会返回 token。
用同一个幂等键重试创建，或调用 `listShareLinks`，都只能取得链接的元数据。

## 预览并安装 {#install}

用安装方 Project 的 key 调用 `previewInstall(token)`，查看 Agent 信息和已发布的修订。
安装方确认后，把预览返回的 `source_revision_id` 作为预期的源修订 ID：

```ts
const preview = await installer.previewInstall(token)
// 安装前先请安装方确认预览中的修订。
const copy = await installer.installSharedAgent(
  token, preview.source_revision_id, installOperationId,
)
```

如果安装返回 `409 agent_share.version_changed`，重新预览，并请安装方确认新发布的修订。
重试同一个请求时沿用原幂等键，为新确认的修订提交安装时使用新键。

## 确认并应用更新 {#update-an-installed-agent}

发布方发布新修订后，安装方可以看到可用更新。由安装方确认并应用更新后，副本才会切换到新修订。

1. 调用 `listInstalledAgents({ update_available: true })`，读取副本的
   `shared_revision_id`，也就是发布方提供的新修订。
2. 用 `getBuild(copyAgentId)` 读取副本的 `working_revision_id`。安装方同意更新后，
   调用 `updateInstalledAgent`，将待更新的源修订传给 `target_source_revision_id`，
   将副本的工作修订传给 `expected_local_revision_id`。任一修订已变更时，刷新后重新确认。
3. 如果响应要求重建 Environment，先取得明确确认，再带上 `confirm_rebuild: true`
   和 `expected_config_version` 重新提交更新。版本号取自 `apply.config_version`，
   确认重建使用新的幂等键。更新进行中可调用 `getUpdateStatus`，查看 `apply`，
   判断修订是否已生效或仍需处理。

## 撤销链接与查看记录 {#revoke-a-link}

用 `listShareLinks` 查看 `share_id` 和撤销时间 `revoked_at`，再调用
`revokeShareLink(agentId, shareId)` 禁止通过该链接预览或新安装。现有副本及其与来源
Agent 的关联记录会保留。服务会记录链接创建、撤销和安装操作，供审计使用。

方法名及签名见 [TypeScript](../reference/typescript-sdk.md#agent-sharing)、
[Python](../reference/python-sdk.md#agent-sharing) 和 [Go](../reference/go-sdk.md#client-methods) SDK 参考。
