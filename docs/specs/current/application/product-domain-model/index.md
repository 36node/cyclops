# 产品与领域模型

> **已下线（2026-11）**：本文描述的是旧的部署链路（runner + Ansible playbook + webhook），相关代码已删除，仅作历史参考。现在的做法见 [应用部署](../../../../architecture/deploy/overview.md)。

本文档定义 Cyclops 应用模块的通用语言、参与者、核心概念、关系与领域边界。如与[功能规格](../../../)冲突，以本目录为准。

## 参与者

| 参与者 | 职责 |
| --- | --- |
| **管理员** | 通过 Admin UI 维护应用配置、在应用详情页触发部署/卸载、查看操作日志 |
| **CI Runner** | 通过 Bearer Token 调用 CI Runner API，在 CI/CD 流程中 upsert/delete 应用配置、获取 Webhook 地址；操作写入配置审计日志（operator: `ci-runner`） |
| **外部自动化系统** | 持有 Webhook token，通过公开 HTTP API 触发部署/卸载并查询任务状态与日志，无需 Admin 会话 |

## 核心概念

### 应用配置（ApplicationConfig）

存储于数据库 `Application` 表，是部署的前置条件。每个应用一条记录，包含：

| 字段 | 说明 |
| --- | --- |
| `id` | 应用标识（slug），创建后不可修改 |
| `name` | 展示名称 |
| `namespace` | 目标 Kubernetes 命名空间 |
| `playbook.image` / `tag` | Ansible cluster 镜像与版本 |
| `playbook.site` | 站点剧本目录 |
| `playbook.inventory` | 目标集群 |
| `playbook.externalHelmChart` | 可选，外部 Helm Chart 仓库 |
| `playbook.extraVars` | 可选，部署变量定义（含默认值与是否可覆盖） |
| `services` | 服务列表，每项含 `name` 与 `type`（Deployment / StatefulSet / CronJob） |

维护入口：

- **Admin UI**：设置 → 应用设置（`/settings/applications`）
- **CI Runner API**：`GET/PUT/DELETE /api/settings/applications`

### 应用部署态（deployStatus）

由 Kubernetes namespace 存在性与 phase 推导，反映「应用是否已在集群中」，与 playbook 任务状态**分离**：

| 状态 | 含义 | Admin UI 表现 |
| --- | --- | --- |
| `UNDEPLOYED` | namespace 不存在 | 空状态页 +「部署应用」按钮 |
| `DEPLOYED` | namespace 活跃 | 服务列表 +「重新部署」「卸载应用」 |
| `TERMINATING` | namespace 删除中 | 保留服务列表，显示「卸载中」 |

### Playbook 任务（PlaybookTask）

异步 `ANSIBLE_PLAYBOOK_APPLY` 任务，无论由 Admin UI 或 Webhook 触发，共用同一任务模型：

| 属性 | 说明 |
| --- | --- |
| `action` | `deploy` 或 `uninstall` |
| `status` | `PENDING` → `RUNNING` → `SUCCEEDED` / `ERROR` |

Admin UI 侧的 `deployTask` 摘要仅用于按钮锁定、加载文案与失败 toast，**不参与** `deployStatus` 推导。

Webhook 触发成功后返回 `202 Accepted`，附带 `task.id` 及状态/日志查询 URL。

### 应用 Webhook（ApplicationHook）

每个应用至多一行，存储加密 token secret：

- 一对公开 URL：deploy / uninstall，共用同一 token
- 通过 CI Runner API `GET /api/settings/applications/:id/hooks` get-or-create 获取
- 删除应用配置时同步删除；token 重新生成后旧 URL 立即失效

## 多入口关系

```mermaid
flowchart TB
  subgraph configEntry [应用配置入口]
    AdminUI[Admin_UI_设置应用设置]
    RunnerAPI[CI_Runner_API]
  end
  subgraph deployEntry [部署卸载入口]
    AppUI[Admin_UI_应用详情]
    WebhookAPI[Webhook_API]
  end
  AppConfig[ApplicationConfig]
  DeployTask[PlaybookTask]
  DeployStatus[deployStatus]
  AppHook[ApplicationHook]

  AdminUI --> AppConfig
  RunnerAPI --> AppConfig
  RunnerAPI --> AppHook
  AppConfig --> DeployTask
  AppHook --> WebhookAPI
  AppUI --> DeployTask
  WebhookAPI --> DeployTask
  DeployTask --> DeployStatus
  AppConfig -.->|"删除不触发卸载"| DeployStatus
```

## 领域不变量

1. **配置与部署态分离**：删除应用配置不会自动卸载 Kubernetes 资源；卸载应用不会删除应用配置。
2. **并发约束**：同一应用同时只能有一个 `PENDING` 或 `RUNNING` 的 playbook 任务（Admin UI 与 Webhook 均适用）。
3. **卸载前置**：namespace 必须存在，否则拒绝卸载（Admin UI 提示「应用未部署，无需卸载」；Webhook 返回 `409 APPLICATION_NOT_INSTALLED`）。
4. **删除阻塞**：存在进行中的 deploy/uninstall 任务时，拒绝删除应用配置（Admin UI 与 CI Runner API 均返回 blocked）。
5. **入口等价性**：Admin UI 与 CI Runner API 对应用配置的 CRUD 共用同一服务层与校验规则；Admin UI 与 Webhook 对部署/卸载共用同一任务创建逻辑与并发保护。

## 所有权与边界

### 应用配置 vs 部署操作

| 维度 | 应用配置 | 部署/卸载 |
| --- | --- | --- |
| 定义 | 应用是什么、部署到哪 | 是否已部署、执行部署/卸载 |
| 入口 | 设置 → 应用设置；CI Runner API | 应用详情页；Webhook API |
| 删除影响 | 移除 DB 记录 + ApplicationHook | 移除 K8s namespace 及 workload |

### Webhook 特有规则

- **部署**：`POST .../deploy` 始终走 redeploy 路径，覆盖首次部署与重新部署；请求体可含可选 `overrides` 覆盖可覆盖变量。
- **卸载**：`POST .../uninstall` 不接受 overrides，复用最后一次成功部署的 extraVars，保证卸载目标与部署一致。
- **权限**：token 可查询该应用下所有 `ANSIBLE_PLAYBOOK_APPLY` 任务，不限触发来源。

## 延伸阅读

实现细节与 API 契约见工程文档：

- [应用部署](../../../../architecture/application/deploy.md)
- [操作日志](../../../../architecture/application/deploy-logs.md)
- [CI Runner API](../../../../architecture/application/ci-runner-api.md)
- [Web Hook](../../../../architecture/application/web-hook.md)
