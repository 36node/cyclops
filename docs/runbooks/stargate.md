# Stargate 0.3.0 接入

Cyclops 支持 `CYCLOPS_AUTH_MODE=stargate` 和 `local`。Helm 默认仍为 local；本地账号继续用 `LOCAL_USERNAME` / `LOCAL_PASSWORD`，不需要 Stargate。

## Stargate 模式

使用官方 `@36node/next-stargate@0.3.0` 管理 HttpOnly refresh cookie，每次读取会话向 Stargate 验证状态。账号停用、会话撤销即时生效；服务故障返回错误，proxy 返回 503，不伪装为密码错误。Access Token 和服务 API key 不发给浏览器。

配置：

- `STARGATE_ENDPOINT`：0.3.0 服务的根地址，不含 `/v1`。
- `STARGATE_API_KEY`：服务端 API key。
- `STARGATE_NAMESPACE`：账户空间；省略为 null。它与 Cyclops 部署命名空间无关。
- `CYCLOPS_ORIGIN`：浏览器访问的公开 origin，例如 `https://cyclops.example.com`；本地开发需包含实际端口。反向代理应保留 Origin。
- `CYCLOPS_ADMIN_ACCOUNT_IDS`：管理员的 Stargate accountId，逗号分隔；默认空列表，不自动提升任一登录账号为管理员。

Helm 使用 `web.authMode: stargate`，其余配置通过 `web.extraEnv` 注入。HTTPS 自动使用 Secure cookie；本地 HTTP 可用。账号资料从新 accounts API 读取，显示 username（缺失时使用 phone、email 或 accountId）。

## 从旧认证迁移

0.3.0 是新的身份模型，不支持旧版用户角色、权限和树形 namespace API。Cyclops 移除了没有调用方的旧认证 CRUD 封装；部署命名空间及其成员仍由 Cyclops 自己管理。

1. 在新的 Stargate 服务准备账号，并核对 accountId 和账户空间。
2. 设置上述连接配置和管理员 ID。旧 JWT 中的 `admin` 角色不再作为授权来源。
3. Cyclops 命名空间成员的身份仍按 accountId 匹配。如果重建账号导致 ID 改变，用管理员更新成员关系；不要把可修改的 username 当作授权 ID。
4. 发布后重新登录，旧 cookie 不迁移。无需再配置 `STARGATE_JWT_SECRET` 或 `STARGATE_JWT_PUBLIC_KEY`；Helm 仅保留已存在的旧密钥供回滚。
5. 验证管理员可管理集群，普通账号只能访问获授权的部署命名空间；停用账号或撤销会话后访问应要求重新登录。

当前接入保留用户名/密码登录；0.3.0 新增的第三方登录需要另外配置提供方，不自动启用。
