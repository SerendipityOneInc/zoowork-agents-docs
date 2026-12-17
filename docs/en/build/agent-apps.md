---
description: Publish an Agent-built web app and embed it in your product with a viewer session for each user.
---

# Build and embed Agent Apps

An Agent can build a web app that you embed in your product. Apps must be enabled for
the organization. To embed a Project's app, use its [Project API key](../get-started/authentication.md)
from your backend.

## Build and publish an app {#publish-an-app}

In a shared Session with an eligible authoring Agent, describe the app you want and ask
for a preview. Authoring tools require a Session without Vault credentials or Session
isolation. The Agent uses `app_publish` to publish the app files as a version. It can use
`app_data` to read or update app data without publishing a new version. Review the preview
and its access rules before taking a version live. With a Project key, you can list apps
and versions and take a version live through the Apps API.

For apps with data collections, the app manifest sets the minimum roles for reading and
writing. Use `self` for data scoped to each viewer and `shared` for data that eligible
viewers can access together. For example, keep a user's drafts in a `self` collection and
put shared results in a `shared` collection with its own role rules.

## Create a viewer session and embed it {#embed-an-app}

Authenticate the user in your product and check their access to the app. On your backend,
use a stable `external_user_id` from your own user system for that person. Give each user
their own viewer session. Choose `viewer` for read access or `contributor` when the user
needs actions that the app allows contributors to perform. The app's declared capabilities
and collection rules still apply.

Make the app version live before issuing viewer sessions. Set `parent_origin` to the
origin of the page containing the iframe, including its scheme and any non-default port.
Use the origin alone, without a path.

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

Return `embed_url` only to that authenticated user's page. Once the page receives the
session response from your backend, put its URL in an iframe:

```html
<iframe id="order-status" title="Order status"></iframe>
```

```js
document.getElementById('order-status').src = session.embed_url
```

Keep the Project key on your server and the embed URL out of logs. The URL contains a
one-time access code. With `parent_origin` set, the iframe must redeem it within 60 seconds.

`ttl_seconds` controls the viewer session lifetime. It defaults to 8 hours and accepts
60 seconds to 24 hours. The response includes `viewer_session_id` and `expires_at`. Reuse
the same operation ID when retrying the same issuance request. If the code has already been
redeemed or has expired and the viewer needs a fresh link, issue a new session with a new
operation ID. Use the session ID to revoke access when needed.

See the [TypeScript](../reference/typescript-sdk.md#agent-apps),
[Python](../reference/python-sdk.md#agent-apps), and [Go](../reference/go-sdk.md#agent-apps)
SDK references for API coverage.
