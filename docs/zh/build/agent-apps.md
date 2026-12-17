---
lang: zh-CN
description: 发布 Agent 制作的网页应用，为每位观看者创建会话，并嵌入你的产品。
source: /en/build/agent-apps
source_hash: 7a82e8bcf19a1af9fe15b918b81c33c36553e1b560d78ad6ebbc6588ed1bee86
---

# 构建与嵌入 Agent Apps

Agent 可以制作网页应用，嵌入你的产品。组织需要启用 Apps。嵌入 Project 的应用时，
在后端使用该 Project 的 [API key](../get-started/authentication.md)。

## 构建与发布应用 {#publish-an-app}

在可制作应用的 Agent 的共享 Session 中描述需求，请 Agent 先做预览。制作工具要求
Session 未使用 Vault 凭据或会话隔离。Agent 用
`app_publish` 将应用文件发布为一个版本，也可以用 `app_data` 读写应用数据，无需
为数据变更发布新版本。将版本上线前，先检查预览和访问规则。使用 Project key 可通过
Apps API 列出应用及版本，并将指定版本上线。

如果应用使用数据集合，在应用清单中配置读写所需的最低角色。用 `self` 保存按观看者隔离
的数据，用 `shared` 保存有权限的观看者可共同访问的数据。例如，把个人草稿放在 `self`
集合，把共享结果放在单独设置了角色规则的 `shared` 集合。

## 创建观看会话并嵌入 {#embed-an-app}

先在你的产品中验证用户身份，并检查该用户是否有权访问应用。后端使用你自己用户系统中的
稳定 ID 作为 `external_user_id`，为每位用户分别签发观看会话。只需读取时分配 `viewer`，
需要执行应用允许贡献者执行的操作时分配 `contributor`。应用声明的能力和集合权限仍然适用。

签发观看会话前，先将应用版本上线。将 `parent_origin` 设为承载 iframe 的网页源，
包含协议和非默认端口（如果有），只填写源，不带路径。

::: code-group

```ts [TypeScript]
const session = await client.apps.viewerSessions.create(appId, {
  external_user_id: authenticatedUser.id,
  role: 'viewer',
  parent_origin: 'https://portal.example.com',
}, operationId)
```

```python [Python]
session = await client.apps.viewer_sessions.create(
    app_id,
    {
        "external_user_id": authenticated_user_id,
        "role": "viewer",
        "parent_origin": "https://portal.example.com",
    },
    idempotency_key=operation_id,
)
```

:::

只将 `embed_url` 返回给该用户的页面。页面收到你的后端返回的会话响应后，将链接
设为 iframe 地址：

```html
<iframe id="order-status" title="订单状态"></iframe>
```

```js
document.getElementById('order-status').src = session.embed_url
```

Project key 留在服务端，嵌入链接避免记入日志。链接包含一次性访问凭据。
指定 `parent_origin` 后，iframe 需要在 60 秒内兑换该凭据。

`ttl_seconds` 控制观看会话有效期，默认 8 小时，可设为 60 秒至 24 小时。响应中包含
`viewer_session_id` 和 `expires_at`。重试同一次签发请求时沿用原操作 ID。如果一次性
凭据已兑换或过期，且用户需要新的链接，使用新的操作 ID 签发会话。需要撤销访问时可使用会话 ID。

API 支持范围见 [TypeScript](../reference/typescript-sdk.md#agent-apps)、
[Python](../reference/python-sdk.md#agent-apps) 和 [Go](../reference/go-sdk.md#agent-apps) SDK 参考。
