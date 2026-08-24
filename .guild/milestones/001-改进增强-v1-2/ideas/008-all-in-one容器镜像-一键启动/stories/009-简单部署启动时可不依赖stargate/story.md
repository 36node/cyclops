---
no: 9
type: "STORY"
title: "简单部署启动时可不依赖stargate"
assigneeId: "vO8U-ND0rKAuZFfTd5ySJ"
ownerId: "LKfhIpbHvTEm8oczF5SSq"
status: "CLOSED"
level: 1
milestone: "改进增强 v1.2"
milestoneNo: 1
parentNo: 8
createdAt: "2026-06-25T08:11:03.148Z"
updatedAt: "2026-07-19T03:28:58.483Z"
---

# 简单部署启动时可不依赖stargate

作为 Cyclops 的本地开发者或单机部署使用者，我希望 Cyclops 支持 `local` 和 `stargate` 两种认证模式，以便在生产环境继续使用 Stargate 统一认证，而在本地或离线环境中可以使用配置的本地账号登录，不依赖外部 Stargate 服务。

### 验收标准

1. 系统支持通过环境变量配置认证模式：

`CYCLOPS_AUTH_MODE=stargate`

或：

`CYCLOPS_AUTH_MODE=local`

1. 当 `CYCLOPS_AUTH_MODE=stargate` 时，系统保持现有行为：
   * 登录请求调用 Stargate。
   * 会话校验使用 Stargate JWT 配置。
   * 继续依赖 `STARGATE_ENDPOINT`、`STARGATE_API_KEY`、`STARGATE_JWT_SECRET` 或 `STARGATE_JWT_PUBLIC_KEY`。
2. 当 `CYCLOPS_AUTH_MODE=local` 时：
   * 系统不调用 Stargate。
   * 登录页仍然可用。
   * 用户通过 `LOCAL_USERNAME` 和 `LOCAL_PASSWORD` 登录。
   * 登录成功后创建与现有 Admin 权限校验兼容的 session。
   * 登录失败时显示登录失败，不得绕过认证。
3. 当 `CYCLOPS_AUTH_MODE=local` 但未配置 `LOCAL_USERNAME` 或 `LOCAL_PASSWORD` 时，系统应明确报错。
4. 现有受保护页面和 API 不需要感知认证来源，仍统一通过现有 session 能力判断登录状态。
5. 未显式配置时，默认使用 `stargate` 模式。
