# 关键场景与验收

> **已下线（2026-11）**：本文描述的是旧的部署链路（runner + Ansible playbook + webhook），相关代码已删除，仅作历史参考。现在的做法见 [应用部署](../../../../architecture/deploy/overview.md)。

本目录定义跨入口、用户或调用方可见且不能仅由[产品与领域模型](../product-domain-model/)完整表达的当前验收场景。

## 编写约定

- 使用 Given / When / Then 描述前置条件、行为与可观察结果。
- 每个场景注明关联领域概念。
- 领域不变量、状态模型与通用流程见[产品与领域模型](../product-domain-model/)；API 参数与错误码细节见工程文档。

---

## 设置 → 应用设置（Admin UI）

### S1 查看应用配置列表

**关联概念：** ApplicationConfig

**Given** 管理员已登录，进入「设置 → 应用设置」
**When** 页面加载完成
**Then** 展示应用配置表格，列含名称、命名空间、目标集群、站点剧本目录；支持按名称搜索、按 site 筛选

### S2 新增应用配置

**关联概念：** ApplicationConfig

**Given** 管理员位于应用设置页
**When** 点击「新增应用配置」，填写合法 JSON 并保存
**Then** 列表出现新应用；左侧导航应用列表同步更新

### S3 编辑应用配置

**关联概念：** ApplicationConfig

**Given** 管理员位于应用设置页，目标应用已存在
**When** 编辑应用 JSON 并保存（`id` 保持不变）
**Then** 列表与左侧导航反映最新配置

### S4 查看应用配置详情

**关联概念：** ApplicationConfig

**Given** 管理员位于应用设置页
**When** 以只读模式查看某应用配置
**Then** 展示完整 JSON，不可编辑

### S5 删除应用配置

**关联概念：** ApplicationConfig、ApplicationHook

**Given** 管理员位于应用设置页，目标应用无进行中的部署/卸载任务
**When** 确认删除某应用配置
**Then** 该应用从列表与导航中移除；关联 ApplicationHook 同步删除；**不会**卸载已部署的 Kubernetes 资源

### S6 删除被阻塞

**关联概念：** ApplicationConfig、PlaybookTask

**Given** 目标应用存在 `PENDING` 或 `RUNNING` 的 deploy/uninstall 任务
**When** 管理员尝试删除该应用配置
**Then** 操作被拒绝并提示存在进行中的任务

---

## 设置 → 应用设置（CI Runner API）

### A1 认证失败

**关联概念：** CI Runner

**Given** 调用方未携带 Bearer Token，或 token 无效/未配置
**When** 请求任意 CI Runner API 端点
**Then** 返回 `401`，错误码 `UNAUTHORIZED`

### A2 查询应用列表

**关联概念：** ApplicationConfig

**Given** 调用方持有有效 Bearer Token
**When** 请求 `GET /api/settings/applications`，可选 `filter[id]`、`filter[namespace]`
**Then** 返回 `200`，body 含匹配的 `applications` 数组

### A3 Upsert 应用配置

**关联概念：** ApplicationConfig

**Given** 调用方持有有效 Bearer Token
**When** 请求 `PUT /api/settings/applications/:id`，body 为合法 ApplicationConfig
**Then** 应用不存在时返回 `201`；已存在时返回 `200`；schema 校验失败返回 `400 APPLICATION_CONFIG_INVALID`；路径 id 与 body id 不一致返回 `400 APPLICATION_ID_IMMUTABLE`

### A4 删除应用配置

**关联概念：** ApplicationConfig、ApplicationHook、PlaybookTask

**Given** 调用方持有有效 Bearer Token
**When** 请求 `DELETE /api/settings/applications/:id`
**Then** 成功返回 `204`；应用不存在返回 `404 APPLICATION_NOT_FOUND`；存在 active deploy/uninstall 任务返回 `409 APPLICATION_DELETE_BLOCKED`；**不会**卸载 K8s 资源

### A5 获取 Webhook 地址

**关联概念：** ApplicationHook

**Given** 调用方持有有效 Bearer Token，目标应用存在
**When** 请求 `GET /api/settings/applications/:id/hooks`
**Then** 返回 `200`，含 `token`、`deployWebhookUrl`、`uninstallWebhookUrl`；首次调用时 get-or-create ApplicationHook

### A6 审计记录

**关联概念：** CI Runner、ApplicationConfig

**Given** CI Runner 成功执行 `PUT` 或 `DELETE`
**When** 操作完成
**Then** 写入 ConfigAuditLog，`operatorId` 为 `ci-runner`，`operatorName` 为 `CI Runner`；失败请求不写入

---

## 应用 → 部署（Admin UI）

### D1 首次部署

**关联概念：** deployStatus、PlaybookTask

**Given** 管理员位于应用详情页，应用 `deployStatus` 为 `UNDEPLOYED`
**When** 点击「部署应用」
**Then** 提示「部署任务已提交」；自动打开 deploy 操作日志；按钮变为「部署中」并禁用

### D2 部署进行中

**关联概念：** deployStatus、PlaybookTask

**Given** 存在 active deploy 任务，namespace 尚未就绪
**When** 页面刷新
**Then** 展示服务列表（非空状态页）；服务卡片显示「部署中」；操作按钮禁用

### D3 重新部署

**关联概念：** deployStatus、PlaybookTask

**Given** 应用 `deployStatus` 为 `DEPLOYED`，无 active 任务
**When** 点击「重新部署」并在确认对话框中确认
**Then** 提示「重新部署任务已提交」；自动打开 deploy 操作日志

### D4 部署失败

**关联概念：** PlaybookTask

**Given** 最近一次 deploy 任务状态为 `ERROR`，无 active 任务
**When** 管理员进入应用详情页
**Then** 展示部署失败 toast；「重新部署」按钮恢复可点击

### D5 并发部署拒绝

**关联概念：** PlaybookTask

**Given** 应用已有 `PENDING` 或 `RUNNING` 的 playbook 任务
**When** 管理员再次点击部署或重新部署
**Then** 提示「应用正在部署或卸载中，请稍候」；不创建新任务

---

## 应用 → 卸载（Admin UI）

### U1 卸载已部署应用

**关联概念：** deployStatus、PlaybookTask

**Given** 应用 `deployStatus` 为 `DEPLOYED`，无 active 任务
**When** 点击「卸载应用」并在确认对话框中确认
**Then** 提示卸载任务已提交；自动打开 uninstall 操作日志

### U2 卸载进行中

**关联概念：** deployStatus、PlaybookTask

**Given** 存在 active uninstall 任务，或 `deployStatus` 为 `TERMINATING`
**When** 管理员位于应用详情页
**Then** 「卸载应用」显示「卸载中」并禁用；重新部署、设置入口等全部操作禁用

### U3 卸载未部署应用

**关联概念：** deployStatus

**Given** 应用 `deployStatus` 为 `UNDEPLOYED`（namespace 不存在）
**When** 管理员尝试卸载（若入口可见）
**Then** 提示「应用未部署，无需卸载」；不创建任务

### U4 卸载完成

**关联概念：** deployStatus

**Given** uninstall 任务成功完成，namespace 已删除
**When** 页面刷新
**Then** `deployStatus` 变为 `UNDEPLOYED`；展示「暂未部署」空状态页

---

## 应用 → 部署/卸载（Webhook API）

### W1 Webhook 触发部署

**关联概念：** ApplicationHook、PlaybookTask

**Given** 调用方持有有效 deploy Webhook URL
**When** 请求 `POST /api/hooks/:token/deploy`，body 可为空或含 `overrides`
**Then** 返回 `202 Accepted`，含 `task.id`、`getStatusUrl`、`getLogsUrl`；创建 deploy playbook 任务

### W2 Webhook 触发卸载

**关联概念：** ApplicationHook、PlaybookTask

**Given** 调用方持有有效 uninstall Webhook URL，应用已部署
**When** 请求 `POST /api/hooks/:token/uninstall`，body 为空或 `{}`
**Then** 返回 `202 Accepted`，含 task 与查询 URL；创建 uninstall playbook 任务；不接受 overrides

### W3 无效 token

**关联概念：** ApplicationHook

**Given** token 无效，或对应应用配置已删除
**When** 请求 deploy 或 uninstall Webhook
**Then** 返回 `404`，错误码 `NOT_FOUND`

### W4 并发拒绝

**关联概念：** PlaybookTask

**Given** 应用已有 `PENDING` 或 `RUNNING` 的 playbook 任务
**When** 通过 Webhook 触发 deploy 或 uninstall
**Then** 返回 `409`，错误码 `APPLICATION_DEPLOY_IN_PROGRESS`

### W5 卸载未部署

**关联概念：** deployStatus

**Given** 应用 namespace 不存在
**When** 通过 Webhook 触发 uninstall
**Then** 返回 `409`，错误码 `APPLICATION_NOT_INSTALLED`

### W6 查询任务状态

**关联概念：** ApplicationHook、PlaybookTask

**Given** 调用方持有有效 token，task 属于该应用
**When** 请求 `GET /api/hooks/:token/tasks/:id`
**Then** 返回任务当前状态；token 无效或 task 不匹配时返回 `404 NOT_FOUND`

### W7 查询任务日志

**关联概念：** ApplicationHook、PlaybookTask

**Given** 调用方持有有效 token，task 属于该应用
**When** 请求 `GET /api/hooks/:token/tasks/:id/logs`
**Then** 以 SSE 推送日志流，含 `status`、`log`、`done` 事件

### W8 Override 校验

**关联概念：** ApplicationConfig、PlaybookTask

**Given** 调用方通过 deploy Webhook 传入 `overrides`
**When** override key 不存在、不可覆盖或值为空
**Then** 返回 `400`，错误码分别为 `APPLICATION_VARIABLE_UNKNOWN`、`APPLICATION_VARIABLE_NOT_OVERRIDABLE`、`APPLICATION_VARIABLE_EMPTY`

---

## 操作日志（Admin UI）

### L1 查看操作日志

**关联概念：** PlaybookTask

**Given** 管理员位于已部署应用详情页，存在历史 deploy 或 uninstall 任务
**When** 点击「操作日志」，切换 deploy / uninstall 标签
**Then** 对话框展示对应任务的 SSE 实时日志输出

### L2 页面自动刷新

**关联概念：** PlaybookTask、deployStatus

**Given** 应用存在 active deploy 或 uninstall 任务
**When** 管理员停留在应用详情页
**Then** 页面定时自动刷新，按钮状态与部署态保持同步
