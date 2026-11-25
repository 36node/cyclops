# 应用 web-hook

> **已下线（2026-11）**：本文描述的是旧的部署链路（runner + Ansible playbook + webhook），相关代码已删除，仅作历史参考。现在的做法见 [应用部署](../deploy/overview.md)。

应用 web-hook 为每个应用生成一对公开 Post 地址（部署与卸载），共用同一 token。持有 token 的外部系统可以触发对应应用部署（初次部署或重新部署）或卸载，并通过返回的任务地址查询状态和 SSE 日志。

## 数据模型

`ApplicationHook` 按 `applicationId` 存储当前有效 token 的加密 secret：

- `applicationId`：应用标识，与 `data/app.config.json` 中的 `applications[].id` 一致，唯一。
- `encryptedSecret`：token 中 secret 部分的 AES-256-GCM 密文（base64）。
- `tokenNonce`：每次生成 token 时随机生成的 nonce/IV（base64）。
- `tokenTag`：AES-GCM 认证标签（base64）。
- 重新生成 token 会覆盖同一行的 `encryptedSecret` / `tokenNonce` / `tokenTag`，旧 token 立即失效。

完整 token 的格式仍为 `wht-<applicationId>-<secret>`。服务端在管理页面或 Runner API 需要展示完整 webhook URL 时，会解密 secret 后拼接完整 token；数据库中不再保存完整明文 token。

加密使用 `applicationId` 作为 AAD，确保密文与应用绑定。即使把某个应用行里的 `encryptedSecret` / `tokenNonce` / `tokenTag` 搬到另一个应用行，也无法通过认证解密。

## 环境变量

可选配置（推荐在生产环境显式设置）：

```bash
WEBHOOK_PUBLIC_BASE_URL=https://admin.example.com
WEBHOOK_TOKEN_ENCRYPTION_KEY=<random-high-entropy-secret>
```

base URL 解析优先级：

1. `WEBHOOK_PUBLIC_BASE_URL` 环境变量（最高优先级，推荐生产环境配置）
2. 请求头回退：`x-forwarded-host` > `host`，协议取 `x-forwarded-proto`（缺省时 localhost 用 http，其余用 https）

约束：

- 所有环境均支持从 request headers 回退生成 base URL。
- 值会去掉尾部 `/`，最终 URL 形如 `<base>/api/hooks/<token>/deploy` 与 `<base>/api/hooks/<token>/uninstall`。
- 当两种来源都无法解析时，web-hook settings 页和 `POST` 接口返回 500。

`WEBHOOK_TOKEN_ENCRYPTION_KEY` 用于派生 AES-256-GCM 加密密钥：

- 生产环境必须显式配置高熵随机字符串，不能使用仓库默认开发值。
- 更换该值会导致已有 `ApplicationHook.encryptedSecret` 无法解密。当前没有无感 key 轮换路径；需要先重新生成所有应用 token，或运行清空脚本使旧 webhook 全部失效后再重新生成。
- 管理页面和 CI Runner API 读取到不可解密的行时返回 500；公开 hook 触发接口对不可解密行统一按无效 token 处理，返回 404。

## 部署说明

本次从明文 token 切换到加密字段时，目标环境如果已有 `ApplicationHook` 行，必须先清空旧行，再执行 schema 同步。否则 `prisma db push` 会因为新增非空字段无法回填而失败。

推荐上线步骤：

```bash
# 1. 使用本次代码中的 reset 脚本，只读查看旧物理表结构中的存量 ApplicationHook
pnpm --filter @repo/services reset:application-hooks

# 2. 确认可以接受旧 webhook 全部失效后，清空旧物理表中的存量行并移除旧 token 唯一约束
pnpm --filter @repo/services reset:application-hooks -- --yes

# 3. 执行 db push / migrate:deploy 应用新 schema
pnpm db:migrate
```

清空后，所有已配置应用的旧部署/卸载 webhook 地址会失效。脚本还会移除旧 schema 中 `token` 字段对应的唯一约束，避免后续 `prisma db push` 在删除旧字段时被遗留约束阻塞。访问对应应用的「设置 -> web-hook」页面，或点击「重新生成」，即可生成新的加密存储 token。

## API

### POST `/api/hooks/:hookToken/deploy`

触发应用部署，初次部署与重新部署均可。请求体可为空，也可传入可覆盖变量：

```json
{
  "overrides": {
    "cronjob_schedule": "*/5 * * * *"
  }
}
```

成功响应为 `202 Accepted`：

```json
{
  "task": { "id": "<task-id>", "status": "PENDING" },
  "getStatusUrl": "https://admin.example.com/api/hooks/<token>/tasks/<task-id>",
  "getLogsUrl": "https://admin.example.com/api/hooks/<token>/tasks/<task-id>/logs"
}
```

错误码：

| 场景 | HTTP | code |
| --- | --- | --- |
| JSON 或 body schema 不合法 | 400 | `INVALID_REQUEST_BODY` |
| override key 不存在 | 400 | `APPLICATION_VARIABLE_UNKNOWN` |
| override key 不允许覆盖 | 400 | `APPLICATION_VARIABLE_NOT_OVERRIDABLE` |
| 变量值为空 | 400 | `APPLICATION_VARIABLE_EMPTY` |
| token 无效或应用不存在 | 404 | `NOT_FOUND` |
| 应用正在部署或卸载中 | 409 | `APPLICATION_DEPLOY_IN_PROGRESS` |
| 无法解析 base URL（env 未配且无 host header） | 500 | `WEBHOOK_BASE_URL_NOT_CONFIGURED` |
| 未预期异常 | 500 | `INTERNAL_SERVER_ERROR` |

### POST `/api/hooks/:hookToken/uninstall`

触发应用卸载。请求体必须为空或空对象 `{}`，不接受 `overrides`（卸载复用最后一次成功部署的变量，保证卸载目标与部署时一致）。

成功响应同样为 `202 Accepted`，返回结构与部署一致（task + 状态/日志查询地址）。

错误码：

| 场景 | HTTP | code |
| --- | --- | --- |
| JSON 不合法或请求体非空对象 | 400 | `INVALID_REQUEST_BODY` |
| token 无效或应用不存在 | 404 | `NOT_FOUND` |
| 应用正在部署或卸载中 | 409 | `APPLICATION_DEPLOY_IN_PROGRESS` |
| 应用未部署，无需卸载 | 409 | `APPLICATION_NOT_INSTALLED` |
| 无法解析 base URL（env 未配且无 host header） | 500 | `WEBHOOK_BASE_URL_NOT_CONFIGURED` |
| 未预期异常 | 500 | `INTERNAL_SERVER_ERROR` |

### GET `/api/hooks/:hookToken/tasks/:id`

查询任务状态。无效 token、任务不存在、任务不属于当前 token 对应应用时统一返回 `404 NOT_FOUND`。

### GET `/api/hooks/:hookToken/tasks/:id/logs`

以 `text/event-stream` 推送任务日志。

事件类型：

- `event: status`：当前任务状态。
- `event: log`：BullMQ job log 增量。
- `event: done`：终态完成并关闭连接。
- `event: error`：流开启后出现任务删除或未预期异常。
- `: keepalive`：无日志时每 15 秒发送一次 SSE comment 保活。

多行日志会按 SSE 协议拆成多行 `data:`，避免浏览器解析时丢行。

## 权限边界

hook token 等价于该应用的部署任务查询凭证：持 token 可查询同应用下 `ANSIBLE_PLAYBOOK_APPLY` 类型任务，不限定任务是否由 webhook 触发。若未来需要严格隔离“只能查询本 webhook 触发的任务”，需要在 Task 上追加 `trigger` 或 `hookId` 标记并升级查询条件。

删除应用前应先清理对应 `ApplicationHook` 行，避免孤儿 hook 行长期残留。若配置已删除但 hook 行仍存在，公开 API 统一返回 `404 NOT_FOUND`，避免泄漏 token 是否真实存在。

## 调用示例

```bash
# 触发部署
curl -X POST "$DEPLOY_URL" \
  -H "Content-Type: application/json" \
  -d '{ "overrides": { "cronjob_schedule": "*/5 * * * *" } }'

# 触发卸载
curl -X POST "$UNINSTALL_URL"

curl "$GET_STATUS_URL"

curl -N "$GET_LOGS_URL"
```
