# ADR-0008：MQTT 改用 JWT 认证和授权，topic 加可配置的前缀

- 状态：已实施（2026-12-08），过渡中：EMQX 还保留 HTTP 回调给没升级的 agent，所有 agent 升级后去掉（见「后果」里的升级三步）
- 取代：[ADR-0002](./0002-declarative-deploy-with-agents.md) 第 6 条里的「身份与权限」（EMQX 的认证和 ACL 委托给 cyclops 的 HTTP 接口）

## 背景

现在 EMQX 的认证和授权都回调 cyclops-web：连接时调 `/api/mqtt/auth` 校验账号密码，每次发布、订阅都调 `/api/mqtt/acl`，结果不缓存。回调地址写在 EMQX 的配置里。这带来三个问题：

1. **broker 只能给 cyclops 一家用**。开发机上多个项目共用一套基础设施（Postgres、Redis、EMQX），其他项目用 JWT 认证，cyclops 的回调配置放不进同一个 broker。生产上也没法和别的系统共用 EMQX。
2. **同一个仓库的多个 worktree 不能同时开发**。topic 固定是 `cyclops/env/…`，agent 的 clientId 固定是 `cyclops-agent-<envId>`，两个 worktree 同时跑会串消息、互相把对方挤下线；回调地址也只能指向一个 cyclops-web。
3. **每一条消息都依赖 cyclops-web**。cyclops-web 不可用时，新连接一律被拒，已连上的客户端也发不出消息。

接入的集群都是我们自己的，或者是有合同的合作方的，而且只有管理员能登记集群。agent 凭证要防的是凭证泄露、配置出错、合作结束后要能断开，不是防恶意集群。所以吊销不要求即时生效。

## 决策

1. **EMQX 用 JWT 认证和授权（HS256），cyclops 是唯一的签发方**。签名密钥 `MQTT_JWT_SECRET` 由 cyclops-web 和 EMQX 共享。EMQX 校验 token 的 `sub` 等于 MQTT 用户名，按 token 里的 `acl` claim 授权。

2. **token 的内容**：
   - agent：`sub` 是 `agent:<envId>`。`acl` 允许订阅 `<root>/env/<envId>/cmd`，允许发布 `<root>/env/<envId>/` 下的 `presence`、`state/+`、`log/+`、`result/+`，最后一条是 `deny all #`。
   - cyclops-web：自己给自己签。允许收发 `<root>/env/#`，最后一条同样是 `deny all #`。不再用超级用户。
   - 最后那条 deny 不能省：EMQX 5.8 实测，列表格式的 `acl` 不带隐含的拒绝，没匹配上的 topic 交给 `authorization.no_match` 处理，共用的 broker 上它可能是 `allow`。

3. **有效期 25 小时，过期由 broker 断开**。保留 EMQX 的默认值 `disconnect_after_expire = true`：token 过期的连接会被断开，过期的 token 也连不上。客户端每 24 小时换一次 token，换好之后主动正常断开，再用新 token 重连。换失败就保持现有连接，隔几分钟重试，最多有 1 小时余量。EMQX 的 JWT 认证不支持连接中途换 token，所以只能重连。

4. **agent 凭证不变，改为用来换 token**。登记集群时签发的 `cya_` 长期凭证，以及重新签发、吊销的流程都照旧。新增接口 `POST /api/agent/mqtt-token`：用凭证换 token，返回 token、剩余有效秒数和 topic 前缀；凭证被吊销后就换不到了。这个接口和 `/mqtt`、观测数据的写入接口一样，是 agent 入口上的固定路径，不用单独配置：控制端 chart 在 agent 访问的域名下把它转给 cyclops-web；agent 从 broker 地址推出它，`wss://<域名>/mqtt` 对应 `https://<域名>/api/agent/mqtt-token`。只有 broker 和 cyclops-web 不在同一个地址时（本地开发：共用的 broker 和各 worktree 的 cyclops-web 是不同端口），才用环境变量 `CYCLOPS_URL` 指定。下一次换 token 的时间按剩余秒数来算，不依赖集群本机的时钟。

5. **重连时不丢消息、不误报离线**：
   - agent 主动正常断开时不会触发遗嘱消息。遗嘱再设几秒的延迟（MQTT 5 的 Will Delay Interval），短暂断开后马上连回来也不会发出离线。
   - agent 和 cyclops-web 改用持久会话（clean start 设为 false，会话保留 2 分钟）。重连那一会儿的 QoS 1 消息由 broker 暂存，连上后再投递。agent 本来就按 requestId 去重，重复投递没有影响。

6. **topic 前缀可配置**：
   - 新增 `MQTT_TOPIC_ROOT`，默认 `cyclops`，生产的 topic 不变。
   - 所有 topic 都由 `@repo/agent-protocol` 按前缀生成和解析，不再写死 `cyclops/env`。
   - agent 的 clientId 带上前缀，变成 `<root>-agent-<envId>`。
   - agent 从换 token 的接口拿到前缀，不用单独配置。
   - 本地每个 worktree 用 `cyclops-<worktree 目录名>` 作前缀，由 `just setup` 写进 `.env`。

7. **gateway 继续用 `cya_` 凭证校验**。`/api/mqtt/auth` 不再是 EMQX 的回调，只剩 gateway 在用，改名为 `/api/agent/verify`。gateway 调它时带的共享 token 还要保留，变量从 `MQTT_AUTH_HOOK_TOKEN` 改名为 `GATEWAY_AUTH_TOKEN`。删掉 `/api/mqtt/acl` 和 `MQTT_PASSWORD`（过渡期间先保留，见「后果」里的升级步骤）。

8. **所有 EMQX 用同一套 JWT 配置**。helm chart、仓库根目录的 `docker-compose.yaml` 都改成上面的 JWT 认证。本地开发也走 MQTT over WebSocket（8083），和生产的 wss 一致；共用的 broker 上 TCP 端口不一定开认证，走 WebSocket 才能保证 token 和 ACL 生效。本机已经有共用的 broker 时，`just services-up` 不再起自己的 EMQX。

## 否掉的方案

- **保留 HTTP 回调，在共用的 broker 上做认证链**：cyclops 的回调遇到不认识的用户返回 `ignore`，交给后面的 JWT 认证器。broker 的配置要知道 cyclops-web 的地址，多个 worktree 还是只能有一个 cyclops-web 负责认证，每次发布、订阅也还要回调。
- **agent 直接把长期 JWT 当凭证，不换 token**：省掉换 token 的接口，但 JWT 没法单独吊销，只能换密钥，所有 agent 一起失效。
- **关掉 `disconnect_after_expire`，只在连接时校验**：不用定时重连，但被吊销的 agent 只要不断线就一直连着，一条连接可能几周不断。
- **吊销时调 EMQX 的管理接口把 agent 踢下线**：吊销能即时生效，但 cyclops 要多管一组 EMQX 的管理凭证。暂时不做，需要时再加，不影响这里的设计。
- **每个项目、每个 worktree 各起一个 EMQX，错开端口**：不用改代码，但每套 broker 都要单独分配端口，也没法和其他项目共用。
- **有效期更短（如 15 分钟）**：吊销生效更快，但每条连接每 10 分钟就要重连一次，cyclops-web 停机几分钟 agent 就会掉线。

## 后果

- 吊销后最晚 25 小时断开连接。吊销时 cyclops 就停止给这个集群下发指令，也丢弃它发上来的消息，剩下的只是连接还挂着。
- 换 token 依赖 cyclops-web：cyclops-web 停机超过 1 小时，又正好赶上 agent 换 token，agent 会掉线，等 cyclops-web 恢复后自动连回来。连接建立之后的收发不再依赖 cyclops-web。
- 签名密钥是对称的，拿到它就能签任意 `acl` 的 token，只能放在 cyclops-web 和 EMQX 的 Secret 里。本地共用 broker 时各个项目用同一把密钥，只适合开发。生产上如果也要和别的系统共用 broker，改用非对称密钥（如 JWKS），各个签发方用自己的私钥。
- 「只有管理员能登记集群」是这里的前提。原来只有集群监控页按管理员限制，登记、重新签发、吊销凭证的操作和「集群与接入」页面只校验了登录，和本决策一起补上了管理员校验。
- 升级分三步，不用控制端和 agent 同时升级：
  1. 先升级控制端。EMQX 的认证链上 JWT 认证器在前，原来的 HTTP 回调在后，授权也保留 HTTP 回调。EMQX 5.8 实测，JWT 认证器收到不是 JWT 的密码时会交给下一个认证器，所以旧 agent 用 `cya_` 凭证照样能连上，由 HTTP 回调认证和授权。默认前缀还是 `cyclops`，旧 agent 的 topic 和 clientId 都不用变。
  2. 再逐个升级 agent，配置不用改，升级后改用 JWT 连接。
  3. 所有 agent 都升级完以后，在下一个版本里去掉 HTTP 回调和 `/api/mqtt/acl`。
- 要改的地方：`packages/agent-protocol`（topic）、`packages/mqtt`（换 token、持久会话、遗嘱延迟）、`services/deploy`（签 token、换 token 的接口、去掉 ACL 回调）、`apps/agent`（agent 的 chart 只加了一个本地开发用的 `cyclopsUrl`，生产不用填）、`apps/gateway`（校验接口和 token 变量改名）、控制端 chart 的 agent 入口路径（`cyclops.agentPaths` 加一条）、`packages/config` 和 `env.example`、helm 的 EMQX 模板、根目录的 `docker-compose.yaml`（取代 `infra/docker/compose.dev.yaml`）和 `tools/dev/dev-services.sh`、`tools/e2e/4-security.sh`。实施后更新 [应用部署](../architecture/deploy/overview.md) 的「安全」一节和 [观测数据通道](../architecture/deploy/observability.md)。
