---
no: 3
type: "STORY"
title: "CI Runner 通过 API 动态增减应用配置"
assigneeId: "vO8U-ND0rKAuZFfTd5ySJ"
ownerId: "LKfhIpbHvTEm8oczF5SSq"
status: "CLOSED"
level: 2
milestone: "改进增强 v1.2"
milestoneNo: 1
parentNo: 1
createdAt: "2026-06-25T02:26:28.184Z"
updatedAt: "2026-07-19T03:28:58.439Z"
---

# CI Runner 通过 API 动态增减应用配置

作为 GitHub Runner，我希望在 CI/CD 流程中通过 API 动态新增、更新或删除 Cyclops 中的应用配置，从而让应用发布流程自动同步到 Cyclops，而不需要人工修改配置文件或重新部署 Cyclops。

### API 范围

* GET /settings/applications 查询应用配置列表，支持通过id、namespace等字段筛选
* PUT /settings/applications/:id 新增/更新应用配置
* DELETE /settings/applications/:id 删除应用配置
* GET /settings/applicatons/:id/hooks 获取webhook地址和webhook token

### 验收标准

* GitHub Runner 可以通过受保护的 API 访问应用配置管理能力。
* API 调用必须经过认证，建议使用专用的 Runner token或API key，不复用普通用户登录态。
* Runner 可以新增一个应用配置，新增后该应用应出现在 Cyclops 应用列表中。
* Runner 可以删除不再需要的应用配置，删除后该应用不应继续出现在应用列表中。
* API 保存配置时必须进行服务端校验，校验规则应与当前应用配置 schema 保持一致。
* API 应返回明确的错误信息，例如配置格式错误、应用 ID 已存在、应用不存在、认证失败等。
* API 操作成功后，Cyclops 应立即读取最新数据库配置，不需要重新部署服务。
* API 操作应记录审计日志，至少包含调用方、操作类型、应用 ID、时间和结果。
* API 设计应保证幂等性，方便 CI/CD 重试；例如按 `application.id` upsert 应用配置。
