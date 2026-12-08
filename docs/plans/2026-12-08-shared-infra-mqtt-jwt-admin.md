# 共用本地基础设施、MQTT 改用 JWT、管理员角色

> 状态：计划（2026-12-08），一个 PR 完成。MQTT 的决策见 [ADR-0008](../adr/0008-mqtt-jwt-and-topic-root.md)。
> 起因：本机上多个项目、同一个仓库的多个 worktree 要同时开发，共用一套 Postgres、Redis、EMQX。cyclops 的 EMQX 用 HTTP 回调认证、topic 和端口写死，放不进共用的 broker，worktree 之间也会串。讨论中还发现「只有管理员能登记集群」在代码里没有强制。

## 这次定下的

| 事项 | 做法 |
| --- | --- |
| 共用什么 | Postgres、Redis、EMQX、Prometheus、Loki 用本机共用的一份（仓库外的 compose）。本地 registry 是 cyclops 专用的，所有 worktree 共用一套 |
| 仓库自带的 compose | 根目录放 `docker-compose.yaml`，包含全部服务，给没有共用 compose 的开发者用。端口和共用的一致，两种用法下 `.env` 不用改 |
| 本地 K8s | OrbStack 自带的 k3s，context 固定 `orbstack`。OrbStack 里其他项目的容器清掉 |
| worktree 怎么隔离 | 每个 worktree 有自己的库名、Web 端口、MQTT topic 前缀、本机 k3s 里的 agent namespace 和集群 id |
| MQTT 认证 | cyclops 签 JWT（HS256），EMQX 按 token 里的 `acl` 授权，`acl` 最后一条显式 `deny all #` |
| token 有效期 | 25 小时，每 24 小时换一次。保留 EMQX 默认的 `disconnect_after_expire = true`，过期由 broker 断开 |
| agent 怎么拿 token | 用登记集群时签发的 `cya_` 长期凭证，在 agent 入口上的固定路径换取，不用单独配置 |
| 吊销 | 最晚 25 小时后断开；吊销时 cyclops 立即停止下发指令、丢弃这个集群的上报 |
| 本机 k3s | 可以装多个 agent，各在自己的 namespace 里；每个 agent 只上报自己部署的应用 |
| 管理员 | 「平台运维」改名为「管理员」，判断规则不变（会话带 stargate 的 `admin` 角色；local 模式的内置账号）。「集群监控」菜单名不变 |
| 集群相关权限 | 「集群监控」下的页面和登记、轮换、吊销集群、签发应用 token 的操作，非管理员一律拒绝 |
| 升级 | 控制端先升级，EMQX 过渡期同时接受 JWT 和旧的 HTTP 回调；agent 逐个升级，不用和控制端同时 |

集群都是我们自己的或有合同的合作方的，只有管理员能登记集群，所以凭证要防的是泄露、配置出错和合作结束后断开，不要求吊销即时生效。

## 目标

1. 本机已经有共用的 Postgres、Redis、EMQX、Prometheus、Loki 时，cyclops 直接接上，只起自己特有的 registry；没有时（外部贡献者），`just services-up` 用根目录的 `docker-compose.yaml` 起一套完整的。两种用法都要实测通过（见「验证」）。
2. 同一个仓库的多个 worktree 能同时跑 `just dev` 和 e2e，各自只看到自己的数据、消息和 agent。
3. cyclops 的 MQTT 认证和授权不再回调 cyclops-web，能和别的项目共用一个 broker。
4. 生产升级时没有集群掉线。
5. 「集群监控」下的页面和操作只有管理员能用，直接访问 URL 或调 server action 也一样。

## 现状和缺口

| | 现在 | 要变成 |
| --- | --- | --- |
| EMQX 认证 | HTTP 回调 `/api/mqtt/auth`，每次发布、订阅回调 `/api/mqtt/acl` | JWT，`acl` claim 授权；过渡期 HTTP 回调排在后面 |
| topic | 写死 `cyclops/env/<envId>/…` | `<root>/env/<envId>/…`，`root` 默认 `cyclops` |
| agent 的 clientId | `cyclops-agent-<envId>` | `<root>-agent-<envId>`（默认值下不变） |
| MQTT 会话 | `clean: true`，断开就丢 | 持久会话，保留 2 分钟；遗嘱带几秒延迟 |
| 本地依赖 | `infra/docker/compose.dev.yaml`，每个 worktree 起一套，按目录名起项目名；Prometheus、Loki 用 9091、3101 | 根目录 `docker-compose.yaml`，项目名固定 `cyclops-dev`；端口和共用的一致（Prometheus 9090、Loki 3100）；本机已有的服务不再起 |
| 本地 K8s | OrbStack 的 k8s 已关闭（2026-12-04 起在真实集群上验证） | 重新开启，每个 worktree 一个 agent，各在自己的 namespace |
| Web 端口 | `next dev -p 3000` 写死 | 按 worktree 取 `PORT` |
| agent 找应用 | `helm list --all-namespaces --selector cyclops.36node.com/managed=true` | 再按 `cyclops.36node.com/agent=<agent 所在 namespace>` 过滤 |
| 角色 | 代码叫 `isOps`，界面叫「平台运维」 | `isAdmin`，界面叫「管理员」 |
| 集群页面权限 | `/clusters` 有校验；`/monitoring/*`、`/deploy/environments` 没有 | 都按管理员校验 |
| 集群操作权限 | `requireOperator()` 只校验登录 | 登记、轮换、吊销集群和应用 token 的操作改用 `requireAdmin()` |

## 方案

### 1. 管理员角色

- **改名**：services 和 admin 里的 `isOps` 改为 `isAdmin`，`OPS_ROLE` 改为 `ADMIN_ROLE`。界面文字「平台运维」改为「管理员」：侧栏用户卡片、访问令牌页说明、应用警报面板说明、命名空间的报错。
- **页面**：`apps/admin/lib/viewer.ts` 加 `requireAdmin()`，不是管理员就 `notFound()`，和 `/clusters` 现在的做法一致。用在 `/clusters`、`/clusters/[id]`、`/monitoring/*`（概览、节点、存储、警报、警报详情和它的拦截路由）、`/deploy/environments`。能放进 layout 的放 layout。
- **server action**：`createEnvironmentAction`、`rotateEnvironmentAction`、`revokeEnvironmentAction`、`issueAppTokenAction`、`revokeAppTokenAction` 改用管理员校验，失败时抛错（不是 404）。应用 token 只出现在「集群与接入」页，跟着页面走。
- **HTTP 接口不动**：`POST /api/deploy/environments` 已经要求全局 token。
- **文档**：术语表、`docs/specs/current/apps/index.md`、ADR-0004 第 9 条、`docs/runbooks/onboard-app.md` 里的「平台运维」改为「管理员」。设计稿画布上的用户卡片同步改名。

### 2. 本地共用基础设施和 worktree 隔离

- **worktree 名**：主目录（`git rev-parse --git-dir` 和 `--git-common-dir` 相同）记为空；其他 worktree 取目录名，转成小写、只留字母数字和 `-`，太长时截断并加短哈希。
- **`just setup` 生成 `.env` 里的 worktree 段**：`tools/dev/worktree-env.sh` 在根目录 `.env` 末尾维护一段带标记的配置，重复执行只替换这一段，不读、不输出其他内容。

  | 变量 | 主目录 | worktree |
  | --- | --- | --- |
  | `DATABASE_URL` 的库名 | `cyclops` | `cyclops_<worktree>` |
  | `PORT` | 3000 | 按 worktree 名字的哈希取 3001～3098 里的一个 |
  | `MQTT_TOPIC_ROOT` | `cyclops` | `cyclops-<worktree>` |
  | `CYCLOPS_LOCAL_AGENT_NAMESPACE`（e2e 用） | `cyclops-agent` | `cyclops-agent-<worktree>` |
  | `CYCLOPS_LOCAL_ENV_ID`（e2e 用） | `local-k8s` | `local-<worktree>` |

  集群 id 按 worktree 区分，是因为本地的 Prometheus、Loki 共用：两个 agent 都用 `local-k8s` 往里写，指标会混在一起、出现重复样本。
- **Web 端口**：`apps/admin` 的 `dev` 脚本去掉 `-p 3000`，Next.js 读 `PORT`（dotenv 在 CLI 解析参数前已经加载）。
- **根目录 `docker-compose.yaml`**：取代 `infra/docker/compose.dev.yaml`（aio 的 compose 不动）。
  - 服务：postgres、redis、emqx、prometheus、loki、registry，`name: cyclops-dev`，所有 worktree 共用一套。
  - 端口都只绑 `127.0.0.1`，和本机共用 compose 的端口一致：5432、6379、1883 / 8083 / 18083、9090、3100，registry 5001。
  - EMQX 用和生产一样的 JWT 配置（见第 4 节），密钥取 `.env` 里的 `MQTT_JWT_SECRET`（compose 会读项目目录下的 `.env`）。这样接共用的 broker 和用自带的 broker 时，`.env` 都不用改。
  - Prometheus 开 `--web.enable-remote-write-receiver`，Loki 用镜像自带的本地配置。
- **`tools/dev/dev-services.sh`**：
  - 逐个检查端口：本机 5432、6379、8083、9090、3100 已经有服务在监听时，不起 compose 里对应的服务，并提示用的是本机已有的；registry 总是用 compose 里的。
  - 库不存在时建库，再执行 `db-push`。
- **Redis**：目前只用于健康检查，共用一个实例，不加 key 前缀。
- **本地观测数据**：gateway 和 e2e 写入的地址默认改为 `http://localhost:9090`、`http://localhost:3100`。本地的 Prometheus、Loki 里会有别的项目的数据，cyclops 写进去的都带 `cluster` 标签，按集群 id 区分。
- **e2e 脚本**：`tools/e2e/lib.sh` 从 `.env` 读 `PORT`、`CYCLOPS_LOCAL_AGENT_NAMESPACE`、`CYCLOPS_LOCAL_ENV_ID`，不再写死 `cyclops-agent`、`local-k8s` 和 3000。本地 agent 连 `ws://host.docker.internal:8083/mqtt`，`CYCLOPS_URL` 指向当前 worktree 的 Web。`compose_dev` 改为用根目录的 compose；`0-env.sh` 检查 broker 拒绝匿名连接时走 WebSocket 端口。
- **文档**：README 的本地开发一节说明两种用法，以及接入本机已有服务的条件（EMQX 的 WebSocket 端口开认证、校验 `sub` 等于用户名、`acl` claim 名为 `acl`、Prometheus 开 remote write），不写具体机器的配置。`AGENTS.md` 的目录地图和其他引用 `compose.dev.yaml` 的地方一起改。

### 2.1 本机环境（OrbStack）

这部分是这台开发机的操作，不进仓库：

1. 清掉 OrbStack 里其他项目的容器和它们的网络，以及 cyclops 旧 worktree 起的那套 compose。数据卷先保留。
2. 本机共用的 compose 加上 Prometheus（9090，开 remote write）和 Loki（3100），和现有的 Postgres、Redis、EMQX 一起起来。
3. 开启 OrbStack 的 k8s（k3s）：`orb config set k8s.enable true`，`orb start k8s`。这会让 Docker 上的容器重启一次，所以放在第 1、2 步之后。
4. 用 `--context orbstack` 确认集群可用；主目录的 agent 装在 `cyclops-agent`，其他 worktree 的装在 `cyclops-agent-<worktree>`，都由 e2e 脚本安装。

### 3. agent 只上报自己部署的应用

- 部署时 `helm upgrade --install` 多打一个标签 `cyclops.36node.com/agent=<agent 所在 namespace>`（`POD_NAMESPACE`；不在集群内运行时用 `CYCLOPS_AGENT_NAMESPACE`）。
- `list()` 只列带自己标签的 release。没有这个标签的旧 release 算作 namespace `cyclops-agent` 里那个 agent 的，下次部署时补上标签。
- 部署和卸载前检查：同名 release 已经带着别的 agent 的标签，就拒绝，提示它归哪个 agent 管。和现在拒绝「不是 cyclops 部署的 release」是同一处逻辑。
- agent 的 chart 本来就支持一个集群装多份（集群级资源的名字带 namespace 后缀），不用改。
- 限制：两个 worktree 用同一个账号部署同名应用，会落到同一个 `u-<账号>` 命名空间里的同一个 release，后部署的会被拒绝。不同 worktree 里的应用要用不同的名字。

### 4. MQTT 改用 JWT

**topic 和 clientId**（`packages/agent-protocol`）

- `topics.ts` 改为 `createTopics(root)`，`parseTopic(topic, root)` 按前缀的段数解析；`ROOT` 常量去掉。
- agent 的 clientId 改为 `<root>-agent-<envId>`。

**签 token**（`services/deploy`）

- 新增 `mqtt-token.ts`：用 `MQTT_JWT_SECRET` 签 HS256，`exp` 为 25 小时后。
- agent 的 claim：`sub` 为 `agent:<envId>`；`acl` 依次为：允许订阅 `<root>/env/<envId>/cmd`，允许发布 `<root>/env/<envId>/presence`、`state/+`、`log/+`、`result/+`，`deny all #`。
- cyclops-web 的 claim：`sub` 为 `MQTT_USERNAME`（默认 `cyclops`）；`acl` 为允许收发 `<root>/env/#`、`deny all #`。
- 新增 `issueAgentMqttToken(username, credential)`：校验 `cya_` 凭证（复用现在 `verifyMqttLogin` 里 agent 的分支），返回 `{ token, expiresIn, topicRoot }`。凭证错误、集群不存在或已吊销时抛具名错误。
- listener 按前缀订阅；收到已吊销集群的 `state`、`log`、`result` 时丢弃（`presence` 现在已经过滤）。

**接口**（`apps/admin`）

- 新增 `POST /api/agent/mqtt-token`：Basic 认证或 JSON body 带用户名和凭证，返回上面的结构。错误统一返回 401，不区分原因。
- 新增 `/api/agent/verify`：gateway 校验 `cya_` 凭证用，带 `GATEWAY_AUTH_TOKEN`，逻辑同现在的 `/api/mqtt/auth`。
- 过渡期保留 `/api/mqtt/auth`、`/api/mqtt/acl`，只给 EMQX 的 HTTP 回调用。

**连接**（`packages/mqtt` 的 `MqttConnection`）

- 选项里的 `password` 改为 `getPassword: () => Promise<{ password: string; expiresIn: number }>`；静态密码的调用方包一层。
- 每次连接前取一次 token，写进 `client.options.password`。mqtt.js 自动重连时沿用旧密码，所以在 `close` 事件里先取新 token 再让它重连。
- 到期前换 token：按 `expiresIn` 的剩余时间，在剩 1 小时时取新 token，成功后 `end()` 正常断开再连；失败就保持现有连接，每 5 分钟重试，直到被 broker 断开。
- 持久会话：`clean: false`，`properties.sessionExpiryInterval: 120`。
- 遗嘱：`will.properties.willDelayInterval` 设 5 秒。

**agent**（`apps/agent`）

- 换 token 的地址从 `MQTT_BROKER_URL` 推出：`wss://<域名>/mqtt` → `https://<域名>/api/agent/mqtt-token`，`ws` 对应 `http`。`CYCLOPS_URL` 可以覆盖（只在本地用）。
- topic 前缀从换 token 的返回里拿，不用配置。
- 换 token 的接口返回 404 时（旧控制端），直接用 `cya_` 凭证连接，走旧的 HTTP 回调。过渡期结束后去掉。
- 观测数据转发不变，仍带 `cya_` 凭证给 gateway。

**cyclops-web**

- 自己签 token，不再用 `MQTT_PASSWORD`；clientId 在进程内固定，重连时接上原来的会话。
- 本地 `MQTT_BROKER_URL` 默认改为 `ws://localhost:8083/mqtt`。

**gateway**（`apps/gateway`）

- `CYCLOPS_AUTH_URL` 指向 `/api/agent/verify`，`CYCLOPS_AUTH_TOKEN` 取 `GATEWAY_AUTH_TOKEN`。代码只改默认值和注释。

**配置**（`packages/config`）

- 新增 `MQTT_JWT_SECRET`（非空即可：本地要和共用 broker 的密钥一致；生产由 chart 生成 48 位随机值）、`MQTT_TOPIC_ROOT`（默认 `cyclops`，用 `nameSchema` 一样的规则校验）。
- `MQTT_AUTH_HOOK_TOKEN` 改名为 `GATEWAY_AUTH_TOKEN`；过渡期两个都认，旧名打一条弃用警告。
- web 端的 `MQTT_PASSWORD` 过渡期保留（HTTP 回调还要校验服务账号），标为弃用。
- 同步 `env.example` 和 `packages/config/README.md`。

**helm**（`infra/helm/cyclops`）

- `secret.yaml`：生成 `MQTT_JWT_SECRET`（已存在就沿用）；`GATEWAY_AUTH_TOKEN` 的值沿用旧的 `MQTT_AUTH_HOOK_TOKEN`，已有安装升级后不变。
- `emqx.yaml`：认证链第 1 个是 JWT（`from = password`、`verify_claims = {sub = "${username}"}`、`acl_claim_name = acl`），第 2 个是原来的 HTTP 回调；授权保留 HTTP 回调；`no_match = deny`。
- `_helpers.tpl` 的 `cyclops.agentPaths`：加 `/api/agent/mqtt-token`（Exact）转给 web。
- `gateway.yaml`、`web.yaml`：变量跟着改名。

## 实施步骤

都在一个 PR 里，按下面的顺序分提交（release-please 按作用域给 admin、agent、gateway 分别发版）：

1. `docs: record the decision to move MQTT auth to JWT`：ADR-0008、ADR-0002 的取代说明、`docs/index.md`、本计划。
2. `feat(admin): rename the ops role to admin and enforce it on cluster pages`：第 1 节，含单元测试和文档。
3. `feat(agent): report only the releases this agent deployed`：第 3 节，含单元测试。
4. `chore(dev): share local infrastructure across projects and worktrees`：第 2 节，含根目录 `docker-compose.yaml`（MQTT 相关的变量先写进去，代码在下一步用上）。第 2.1 节的本机操作在这一步之前做完。
5. `feat(admin): sign MQTT JWTs and let agents exchange credentials for them`：第 4 节里的 agent-protocol、services、接口、配置、helm、compose。
6. `feat(agent): connect to MQTT with exchanged JWTs`：第 4 节里的 `MqttConnection` 和 agent。
7. `feat(gateway): verify agent credentials at the new endpoint`：gateway 的默认值。
8. `docs: describe JWT auth and topic roots in the deploy architecture`：`deploy/overview.md` 的 topic 表和「安全」、`observability.md`、`runbooks/agent.md`、ADR-0008 状态改为「已实施，过渡中」。

## 验证

- **单元测试**：
  - `createTopics` / `parseTopic`：默认前缀和自定义前缀、错误前缀不解析。
  - token：agent 和 web 的 claim，`acl` 最后一条是 `deny all #`；凭证错误、吊销后换不到。
  - `MqttConnection`：到期前换 token 并重连，换失败保持连接。
  - agent：`list()` 只列自己的；别的 agent 的同名 release 拒绝部署。
  - `requireAdmin()` 和几个集群 action 的拒绝路径。
- **e2e**（本机 OrbStack 的 k3s），每个场景都跑 `just dev`、`just e2e 0`、`1`、`2`、`4`、`5`：
  - **场景 A：只用仓库自带的 compose**。停掉本机共用的 compose，`just services-up` 用根目录的 `docker-compose.yaml` 起全部服务（postgres、redis、emqx、prometheus、loki、registry）。这是外部开发者的用法。
  - **场景 B：共用的加 cyclops 特有的**。起本机共用的 compose，`just services-up` 只起 registry，其余接共用的。
  - **场景 B 下两个 worktree 同时跑**：各自的库、端口、topic 前缀，各自的 agent 装在各自的 namespace，界面只看到自己的应用和集群。
  - `4-security.sh`：topic 加前缀；越权发布、订阅被拒；吊销后换不到 token；用短有效期的 token 验证到期被断开。
  - 过渡：用旧版 agent 镜像（`cya_` 直接当密码）连新的控制端，能连上并部署。
- **界面**：管理员看到「集群监控」并能登记集群；普通账号（stargate 测试环境）看不到菜单，直接访问 `/monitoring/glance`、`/deploy/environments` 返回 404。
- `just check` 全部通过。

## 上线

1. 发控制端版本。EMQX 同时接受 JWT 和 HTTP 回调，旧 agent 照常连接。
2. 逐个集群升级 agent，配置不用改。在 EMQX 的客户端列表里确认它换成了 JWT（连接的认证方式）。
3. 所有 agent 都升级后，进入下面的后续。

## 后续（不在这个 PR）

- 去掉过渡：EMQX 的 HTTP 回调、`/api/mqtt/auth`、`/api/mqtt/acl`、web 端的 `MQTT_PASSWORD`、`MQTT_AUTH_HOOK_TOKEN` 旧名、agent 里换 token 404 时的回退。
- 需要吊销即时生效时，吊销集群凭证时调 EMQX 的管理接口把 agent 踢下线。
- 生产要和别的系统共用 broker 时，改用非对称密钥（如 JWKS）。
