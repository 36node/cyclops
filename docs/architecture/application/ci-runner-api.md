# CI Runner 应用配置 API

> **已下线（2026-11）**：本文描述的是旧的部署链路（runner + Ansible playbook + webhook），相关代码已删除，仅作历史参考。现在的做法见 [应用部署](../deploy/overview.md)。

CI Runner 应用配置 API 面向 GitHub Runner 等自动化发布流程开放，用于在 CI/CD 中同步 Cyclops 应用配置。Runner 可以新增、更新、删除应用配置，并获取对应应用的 web-hook 地址和 token。

## 认证

所有接口都需要 Runner 专用 token：

```bash
Authorization: Bearer $CI_RUNNER_API_TOKEN
```

`CI_RUNNER_API_TOKEN` 在 Admin 服务端环境变量中配置，最小长度为 20。未配置、缺失请求头或 token 不匹配时，所有 Runner API 都返回：

```json
{
  "code": "UNAUTHORIZED",
  "error": "Unauthorized"
}
```

HTTP 状态码为 `401`。

## Secret 管理

- `CI_RUNNER_API_TOKEN` 只作为服务端环境变量注入，不进入 client env 或前端 bundle。
- 不要在 PR body、日志、截图、聊天记录或文档示例中写入真实 token。
- token 轮换方式为更新部署环境中的 `CI_RUNNER_API_TOKEN`，然后重启或重新发布 Admin 服务。
- 当前设计只有一个静态 token，轮换后旧 token 立即失效，没有宽限期。

## 响应契约

- `GET /api/settings/applications` 返回 `200 { "applications": ApplicationConfig[] }`。
- `PUT /api/settings/applications/:id` 新建时返回 `201 ApplicationConfig`，更新时返回 `200 ApplicationConfig`。
- `DELETE /api/settings/applications/:id` 成功时返回 `204`，无响应体。
- `GET /api/settings/applications/:id/hooks` 返回 `200 { "applicationId": string, "token": string, "deployWebhookUrl": string, "uninstallWebhookUrl": string }`。
- 错误统一返回 `{ "code": string, "error": string, "details"?: Record<string, string> }`。

## ApplicationConfig

请求体复用 Cyclops 应用配置 schema。`PUT` 的路径 `:id` 是权威 id，如果请求体缺少 `id` 会自动填充；如果请求体 `id` 与路径不一致，返回 `400 APPLICATION_ID_IMMUTABLE`。

最小示例：

```json
{
  "name": "Sample App",
  "namespace": "sample",
  "playbook": {
    "image": "registry.example.com/cyclops/sample-playbook",
    "inventory": "inventories/stage/hosts",
    "site": "sample-app",
    "tag": "v1.0.0"
  },
  "services": [
    {
      "name": "sample-api",
      "type": "Deployment"
    }
  ]
}
```

## GET /api/settings/applications

查询应用配置列表。支持使用 JSON:API 风格的 `filter` 参数按 `id` 和 `namespace` 精确过滤，服务端会在数据库查询阶段应用过滤条件。

```bash
curl "$CYCLOPS_ADMIN_URL/api/settings/applications?filter[namespace]=sample" \
  -H "Authorization: Bearer $CI_RUNNER_API_TOKEN"

curl "$CYCLOPS_ADMIN_URL/api/settings/applications?filter[id]=sample-app&filter[namespace]=sample" \
  -H "Authorization: Bearer $CI_RUNNER_API_TOKEN"
```

不支持裸 `?id=` / `?namespace=` 查询参数，也不支持未知 `filter` 字段；查询参数校验失败返回 `400 INVALID_QUERY`。

成功响应：

```json
{
  "applications": [
    {
      "id": "sample-app",
      "name": "Sample App",
      "namespace": "sample",
      "playbook": {
        "image": "registry.example.com/cyclops/sample-playbook",
        "inventory": "inventories/stage/hosts",
        "site": "sample-app",
        "tag": "v1.0.0"
      },
      "services": [
        {
          "name": "sample-api",
          "type": "Deployment"
        }
      ]
    }
  ]
}
```

## PUT /api/settings/applications/:id

按路径 id 新增或更新应用配置。该接口是幂等 upsert，适合 CI/CD 重试。

```bash
curl -X PUT "$CYCLOPS_ADMIN_URL/api/settings/applications/sample-app" \
  -H "Authorization: Bearer $CI_RUNNER_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d @application-config.json
```

结果：

- 新建应用配置返回 `201`。
- 更新已有应用配置返回 `200`。
- 服务端校验失败返回 `400 APPLICATION_CONFIG_INVALID`，并在 `details` 中返回字段级错误。
- 请求体不是合法 JSON 返回 `400 INVALID_REQUEST_BODY`。
- 请求体 `id` 与路径 id 不一致返回 `400 APPLICATION_ID_IMMUTABLE`。
- 并发请求同时创建同一个新 id 时，落后的创建请求可能返回 `409 APPLICATION_ID_EXISTS`。先后对同一 id 发起 `PUT` 不会触发该错误：第一次返回 `201`，后续请求会按更新处理并返回 `200`。

成功写入后，Admin 的 `/settings/applications` 页面和左侧应用导航会重新验证缓存，刷新后可读到最新数据库配置，不需要重新部署 Admin。

## DELETE /api/settings/applications/:id

删除应用配置。

```bash
curl -X DELETE "$CYCLOPS_ADMIN_URL/api/settings/applications/sample-app" \
  -H "Authorization: Bearer $CI_RUNNER_API_TOKEN"
```

结果：

- 成功删除返回 `204`。
- 应用不存在返回 `404 APPLICATION_NOT_FOUND`。
- 应用存在进行中的部署或卸载任务时返回 `409 APPLICATION_DELETE_BLOCKED`。

删除应用配置会同步删除该应用的 `ApplicationHook` 行，但不会卸载已经部署的 Kubernetes 资源。

## GET /api/settings/applications/:id/hooks

获取应用 web-hook token 和完整调用地址（部署与卸载）。该接口采用 get-or-create 语义：首次调用会为应用创建 `ApplicationHook` 行，后续调用返回同一个 token。

```bash
curl "$CYCLOPS_ADMIN_URL/api/settings/applications/sample-app/hooks" \
  -H "Authorization: Bearer $CI_RUNNER_API_TOKEN"
```

成功响应：

```json
{
  "applicationId": "sample-app",
  "token": "wht-sample-app-<secret>",
  "deployWebhookUrl": "https://admin.example.com/api/hooks/wht-sample-app-%3Csecret%3E/deploy",
  "uninstallWebhookUrl": "https://admin.example.com/api/hooks/wht-sample-app-%3Csecret%3E/uninstall"
}
```

`deployWebhookUrl` 用于触发部署（初次部署或重新部署），`uninstallWebhookUrl` 用于触发卸载，两者共用同一 token。

结果：

- 应用不存在返回 `404 APPLICATION_NOT_FOUND`。
- 无法解析公开 base URL 时返回 `500 WEBHOOK_BASE_URL_NOT_CONFIGURED`。

base URL 解析规则与应用 web-hook 页面一致：优先使用 `WEBHOOK_PUBLIC_BASE_URL`，未配置时回退到请求头中的 `x-forwarded-host` 或 `host`。

## 错误码

| 场景 | HTTP | code |
| --- | --- | --- |
| 缺失 token、错误 token 或 `CI_RUNNER_API_TOKEN` 未配置 | 401 | `UNAUTHORIZED` |
| 查询参数不合法，例如裸 `id` / 未知 `filter` 字段 / 空过滤值 | 400 | `INVALID_QUERY` |
| 请求体不是合法 JSON | 400 | `INVALID_REQUEST_BODY` |
| 应用配置 schema 校验失败 | 400 | `APPLICATION_CONFIG_INVALID` |
| 请求体 id 与路径 id 不一致 | 400 | `APPLICATION_ID_IMMUTABLE` |
| 应用不存在 | 404 | `APPLICATION_NOT_FOUND` |
| 并发创建同一个新应用 id 时，落后的创建请求发现 id 已存在 | 409 | `APPLICATION_ID_EXISTS` |
| 应用存在进行中的部署或卸载任务，暂不能删除 | 409 | `APPLICATION_DELETE_BLOCKED` |
| 无法解析 web-hook base URL | 500 | `WEBHOOK_BASE_URL_NOT_CONFIGURED` |
| 未预期异常 | 500 | `INTERNAL_SERVER_ERROR` |

## 审计

成功的 `PUT` 和 `DELETE` 会复用应用配置 CRUD 服务写入 `ConfigAuditLog`：

- `operatorId`: `ci-runner`
- `operatorName`: `CI Runner`
- `resourceType`: `application`
- `resourceId`: 应用 id
- `operation`: `create`、`update` 或 `delete`

当前审计表没有独立的结果字段。只有写操作成功完成时才会新增审计记录；失败请求不会写入审计日志。
