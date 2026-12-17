---
description: Publish a Build Agent, install a read-only copy in another Project, and apply updates with the recipient's approval.
---

# Share and install Agents

Use [Project API keys](../get-started/authentication.md) for both sides of the workflow.
The publisher shares a revision of a Platform Build Agent. The recipient installs a copy
in their own Project and uses its new `agent_id` to [start Sessions](./sessions.md).
The copy's definition is read-only. Runs on it are billed to the installer.

## Publish and create a share link {#publish-and-share}

Read the Agent's Build with `getBuild`. Apply its latest saved revision before publishing.
The revision must be portable to the recipient Project. Use Skills included in the Agent
source or globally available Skills, and an Environment that can be recreated from the source.
Call `publishBuild` with the `effective_revision_id` as `revision_id` and the current
`shared_revision_id` as `expected_shared_revision_id`. Send null for the expected shared
revision on the first publication. If the shared revision changed, read the Build again
before deciding what to publish.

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

Give the returned `token` only to the intended recipient. Treat it as an install credential
and keep it out of logs. The token is returned only on initial creation. A replay with the
same idempotency key or a call to `listShareLinks` returns link metadata without the token.

## Preview and install {#install}

With the receiving Project's key, call `previewInstall(token)` to inspect the Agent and
its current published revision. After the recipient confirms, pass the preview's
`source_revision_id` as the expected source revision:

```ts
const preview = await installer.previewInstall(token)
// Ask the recipient to confirm the preview before installing.
const copy = await installer.installSharedAgent(
  token, preview.source_revision_id, installOperationId,
)
```

If installation returns `409 agent_share.version_changed`, preview again and get confirmation
for the newly published revision. Reuse the operation's idempotency key when retrying the
same request. Use a new key for a newly confirmed revision.

## Review and apply updates {#update-an-installed-agent}

Publishing a new revision makes it available to the recipient. The installed copy keeps
its current revision until the recipient accepts and applies the update.

1. Call `listInstalledAgents({ update_available: true })`. Read the copy's
   `shared_revision_id`, which is the revision offered by the publisher.
2. Read `getBuild(copyAgentId)` for the copy's `working_revision_id`. Once the
   recipient approves the update, call `updateInstalledAgent` with the offered revision
   as `target_source_revision_id` and the working revision as `expected_local_revision_id`.
   If either revision changed, refresh and review the new pair before resubmitting.
3. If the result asks for an Environment rebuild, get explicit confirmation before sending
   the update with `confirm_rebuild: true` and `expected_config_version` from
   `apply.config_version`. Use a new idempotency key for this confirmation.
   While an update is in progress, call `getUpdateStatus` and inspect `apply` to see
   whether the revision took effect or needs attention.

## Revoke a link and inspect its history {#revoke-a-link}

Use `listShareLinks` to find the `share_id` and `revoked_at` timestamp, then call
`revokeShareLink(agentId, shareId)` to stop that link from being used for previews and
new installations. Existing copies and their recorded relationship to the source are
retained. The service records link creation, revocation, and installation for audit.

See the [TypeScript](../reference/typescript-sdk.md#agent-sharing), [Python](../reference/python-sdk.md#agent-sharing),
and [Go](../reference/go-sdk.md#client-methods) SDK references for method names and signatures.
