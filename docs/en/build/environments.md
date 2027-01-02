---
description: Create a custom sandbox Environment, check its build, and pin a ready version to an Agent.
---

# Environments

An Environment defines the software, image files, build steps, and network policy for a
cloud sandbox. Agents use a managed default Environment, so you can run tasks without
creating an Environment first.

## API availability

A [Platform API key](../get-started/authentication.md) determines which Environments you can manage.

| Key | List, create, version, and archive | Read by ID |
| --- | --- | --- |
| Default Project | Shared Environments in the organization | Organization scope |
| Named Project | That Project's Environments | That Project and shared Environments in the same organization |

A named Project can read a shared Environment by ID even when it does not appear in the
Project's list. An attempt to modify an Environment outside the key’s scope returns `404 service_api.not_found`.
Omit `resource.scope` on creation. An explicit scope must match the key.

## Use the default Environment {#what-an-environment-holds}

When creating an Agent, omit `environment_id` and `environment_version`. The Agent resolves
and pins the managed default Environment. Sessions use that Agent's Environment; they do
not take a separate Environment ID.

The default image includes the languages, document libraries, utilities, and browser
described in [Cloud sandbox reference](./cloud-sandbox-reference.md). Check that inventory
before depending on additional software.

Keep task files in `/workspace`; ask the Agent to create them with its file tools and
use [Files and artifacts](./files.md) to publish and retrieve results. Changes made inside
a running sandbox do not create an Environment version. Software installed at runtime is
not guaranteed to survive sandbox replacement.

## Custom image builds {#build-states}

Use a custom Environment when every new sandbox needs the same dependencies. This example
shows how to declare an `apt` dependency. The [default image](./cloud-sandbox-reference.md)
already includes `jq`, so use a package missing from that image to verify a custom installation.
Reuse the client from [Quickstart](../get-started/quickstart.md) or the curl
setup from [Authentication](../get-started/authentication.md). The TypeScript and Python SDKs require an
`ownership` argument. The gateway replaces the placeholders below with ownership from the key.

::: code-group

```ts [TypeScript]
const env = await client.createEnvironment({
  resource: { name: 'reports', config: { packages: { apt: ['jq'] } } },
  ownership: { owner_uid: '', org_id: '' },
})
```

```python [Python]
env = await client.create_environment(
    {"name": "reports", "config": {"packages": {"apt": ["jq"]}}},
    ownership={},
)
```

```go [Go]
env, err := client.CreateEnvironment(ctx, zoowork.Object{
    "resource": zoowork.Object{
        "name": "reports",
        "config": zoowork.Object{
            "packages": zoowork.Object{"apt": []string{"jq"}},
        },
    },
}, "")
if err != nil {
    return err
}
fmt.Println(env["environment_id"], env["latest_version"])
```

```bash [curl]
curl -sS --fail-with-body "$ZOOWORK_BASE_URL/environments" \
  -H "Authorization: Bearer $ZOOWORK_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"resource":{"name":"reports","config":{"packages":{"apt":["jq"]}}}}'
```

:::

1. Save the returned `environment_id` and `latest_version`. Creation queues a build.
2. Check `GET /environments/{id}/versions/{version}?resource_class=pro` for the
   [Platform compute class](./cloud-sandbox-reference.md#sandbox-specifications).
   Wait for `status: ready`. If the build fails, inspect
   `GET /environments/{id}/versions/{version}/logs?resource_class=pro`.
3. When [creating an Agent](./agents.md), set `resource.environment_id` and
   `resource.environment_version` to the ID and ready version number. A new build does
   not update existing Agents. The first sandbox creation locks the Agent's Environment.

To change the image, submit a new configuration to `POST /environments/{id}/versions`
under `resource.config`. Use `packages.apt`, `packages.npm`, or `packages.pip` for dependencies,
and `build.script` and `build.verify_script` for installation and verification.
Include small files inline in `files` with `path` and `contentBase64`. Platform keys cannot
use `/environments/uploads`.

Outbound access defaults to `unrestricted`. To restrict sandbox traffic, set
`networking.type` to `limited` and list permitted hostnames in `networking.allowed_hosts`.
Required platform services may still be reachable. Review [tool permissions](./permissions.md) separately for tools that run outside the sandbox.

## Related

- [Cloud sandbox reference](./cloud-sandbox-reference.md) — inspect the default software.
- [Files and artifacts](./files.md) — create files and retrieve published outputs.
