---
title: Environments
description: 创建自定义 sandbox Environment，检查构建状态，并为 Agent 指定已就绪的版本。
source: /en/build/environments
source_hash: bb8fc1d681c3b548a1ab395849ba3af1536ac78a01d714456df9ad8786b8b2bd
---

# Environments

Environment 定义云端 sandbox 的软件、镜像文件、构建步骤和网络策略。
Agent 使用托管的默认 Environment，因此无需先创建 Environment 就能运行任务。

## API 可用范围 {#api-availability}

[Platform API key](../get-started/authentication.md) 所属的项目决定你能管理哪些 Environment。

| 密钥所属项目 | 可列出、创建、添加版本和归档 | 可按 ID 读取 |
| --- | --- | --- |
| 默认项目 | 组织共享的 Environment | 组织范围 |
| 具名项目 | 本项目的 Environment | 本项目及同一组织共享的 Environment |

具名项目的列表不包含组织共享的 Environment，但知道 ID 时可以读取。
修改权限范围外的已有 Environment 时返回 `404 service_api.not_found`。创建时省略 `resource.scope` 即可，显式传入时必须与密钥范围一致。

## 使用默认 Environment {#一个-environment-里有什么}

创建 Agent 时，省略 `environment_id` 和 `environment_version`。
Agent 会解析并固定托管的默认 Environment。Session 使用其所属 Agent 的 Environment，
不接受单独的 Environment ID。

默认镜像包含[云沙箱参考](./cloud-sandbox-reference.md)列出的编程语言、文档库、实用工具和浏览器。
依赖额外软件前，先检查这份清单。

任务文件保存在 `/workspace`。让 Agent 使用文件工具创建文件，再按[文件与产物](./files.md)发布并获取结果。
修改运行中的 sandbox 不会创建 Environment version。
运行时安装的软件不保证在 sandbox 替换后仍然存在。

## 自定义镜像构建 {#构建状态}

如果每个新 sandbox 都需要相同的依赖，可以创建自定义 Environment。下面以 `jq` 为例演示如何声明 `apt` 依赖。
[默认镜像](./cloud-sandbox-reference.md)已包含 `jq`，验证自定义安装时请换用默认镜像中没有的软件包。
复用[快速开始](../get-started/quickstart.md)中的客户端，或按[鉴权](../get-started/authentication.md)配置 curl。
TypeScript 和 Python SDK 要求传入 `ownership`，网关会根据密钥覆盖示例中的占位值。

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

1. 保存响应中的 `environment_id` 和 `latest_version`。创建成功后，构建任务进入队列。
2. 按 [Platform 算力规格](./cloud-sandbox-reference.md#沙箱规格)查询
   `GET /environments/{id}/versions/{version}?resource_class=pro`，等待 `status` 变为 `ready`。
   如果构建失败，通过 `GET /environments/{id}/versions/{version}/logs?resource_class=pro` 查看日志。
3. [创建 Agent](./agents.md) 时，把 ID 和已就绪的版本号分别填入 `resource.environment_id` 和
   `resource.environment_version`。新构建不会自动更新已有 Agent。首次创建 sandbox 后，Agent 的 Environment 锁定。

修改镜像时，将新配置放在 `resource.config` 中，提交到 `POST /environments/{id}/versions`。
通过 `packages.apt`、`packages.npm` 或 `packages.pip` 声明依赖，用 `build.script` 和
`build.verify_script` 执行安装和验证。小文件可以在 `files` 中用 `path` 和 `contentBase64` 内联传入。
Platform key 不能调用 `/environments/uploads`。

出站网络默认采用 `unrestricted`。如需限制 sandbox 出站访问，将 `networking.type` 设为
`limited`，用 `networking.allowed_hosts` 列出允许访问的主机名。平台运行所需的服务仍可能可达。对于在 sandbox 外运行的工具，
请单独检查[工具权限](./permissions.md)。

## 相关文档 {#related}

- [云沙箱参考](./cloud-sandbox-reference.md)：查看默认软件。
- [文件与产物](./files.md)：创建文件并获取已发布的输出。
