# 应用部署

应用仓库发布 OCI Helm chart，通过 GitHub Action 或 CLI 按集群、命名空间和应用名部署。Cyclops 通过 MQTT 下发指令，由目标集群的 agent 执行 `helm upgrade --install`。决策和取舍见 [ADR-0002](../../adr/0002-declarative-deploy-with-agents.md) 和 [ADR-0003](../../adr/0003-k8s-only-action-trigger-secrets.md)（只支持 K8s 集群和 helm），安装 agent 见 [runbook](../../runbooks/agent.md)。

应用也可以直接在界面上创建，见 [ADR-0004](../../adr/0004-app-is-a-chart-in-a-namespace.md)。旧格式的后台操作与历史记录仍可用。部署状态和执行日志通过 `GET /api/deploy/deployments/[id]` 查询，目标工作负载的日志通过 `GET /api/deploy/targets/logs` 查询。迁移与退役记录见[收尾清单](../../plans/archive/2026-12-13-deploy-target-migration-cleanup.md)。

## 组成

```text
应用仓库                     cyclops（admin + services/deploy）              目标集群
Action / CLI ─────▶  /api/deploy/*  ──▶  Release / Deployment（Postgres）
                                          │ MQTT（EMQX，JWT 认证，按 token 授权）
                                          ▼
                                    <root>/env/<envId>/cmd  ──▶  agent ──▶ helm
                     TargetState ◀── state / log / result / presence ◀──┘
```

| 单元 | 位置 | 职责 |
| --- | --- | --- |
| 协议 | `packages/agent-protocol` | MQTT topic、指令 / 结果 / 状态的 Zod schema、`.cyclops/` 清单的 schema |
| agent | `apps/agent` | 校验、去重、执行指令；发现自己管理的目标并主动上报状态 |
| 业务层 | `services/deploy` | 集群与凭证、版本、部署、变量覆盖、即时请求（日志等）、MQTT 监听 |
| CLI | `apps/cli`，发布成 npm 包 `@36node/cyclops-cli` | 用显式参数按名称创建、部署和清理应用，管理应用 Secret |
| GitHub Action | 根目录 `action.yml`，脚本在 `tools/deploy-action/` | 解析 `.cyclops/<target>/`，或使用显式参数调用 CLI；用法见[给应用接入 cyclops](../../runbooks/onboard-app.md) |
| 界面和 API | `apps/admin` 的 `/deploy/*`、`/api/deploy/*`、`/api/agent/*`、`/api/mqtt/*` | 页面、给 CI 的部署 API、agent 换 MQTT token 和网关校验凭证、过渡期 EMQX 的认证 / 授权回调 |

## 概念

| 概念 | 含义 |
| --- | --- |
| 集群（Environment） | 一个接入 cyclops 的 K8s 集群，对应一个 agent、一份凭证 |
| 版本（Release） | 部署时采用的不可变 chart 引用、版本和 values |
| profile | 后端记录中的配置标识。按名称部署时固定为 `default` |
| 目标（target） | 集群里的一个 Helm release，由集群、命名空间和 release 名确定。一个目标只归一个应用 |
| 部署（Deployment） | 一次部署或卸载：应用 × 版本 × 集群 × profile。它的 id 就是下发给 agent 的 requestId |

界面上，「应用管理」列出各 namespace 里的应用和实例。旧的应用列表（`/deploy/apps`，从集群「接入」页的「用 .cyclops/ 发布的应用（旧）」进入）按顶栏选中的集群列出目标；选「全部集群」并且有不止一个集群时，先显示一张「应用 × 集群」的总表（每格是这个应用在这个集群里各 profile 的版本和状态），下面是每个目标的明细和操作。

## `.cyclops/` 目录

```text
.cyclops/<target>/
  env.yaml       cluster、namespace、name
  values.yaml    Helm values
```

GitHub Action 用 `target` 读取这两个文件。应用仓库的构建流程负责推送 chart。CLI 接收显式参数，values 按上一次 CI 的配置做三方合并。

## MQTT

| topic | 方向 | 内容 |
| --- | --- | --- |
| `<root>/env/<envId>/cmd` | cyclops → agent | 指令。带 requestId、过期时间；会改变目标的指令 agent 先回一行确认 |
| `<root>/env/<envId>/presence` | agent → cyclops | 在线状态、集群公钥和 agent 支持的能力（`features`，如 `namespace-patterns`），retained；掉线由遗嘱消息发布（延迟 5 秒，换 token 重连不误报） |
| `<root>/env/<envId>/state/<target>` | agent → cyclops | 目标的工作负载和实例快照，retained。变化时和每 30 秒上报，cyclops 存进 `TargetState`，界面只读库 |
| `<root>/env/<envId>/log/<requestId>` | agent → cyclops | 执行输出，逐行，带序号 |
| `<root>/env/<envId>/result/<requestId>` | agent → cyclops | 最终结果，retained，cyclops 处理后清除（cyclops 重启期间的结果不丢） |

`<root>` 是 topic 前缀（`MQTT_TOPIC_ROOT`，默认 `cyclops`，[ADR-0008](../../adr/0008-mqtt-jwt-and-topic-root.md)）。共用一个 broker 的多套 cyclops（如本机的多个 worktree）各用各的前缀；agent 不用配置，换 token 时由控制端告诉它。agent 的 clientId 是 `<root>-agent-<envId>`。

连接是 MQTT 5 的持久会话，断开后 broker 保留 2 分钟：换 token 重连、网络闪断期间的指令和上报不丢。

指令集是固定的：`deploy`、`uninstall`、`status`、`logs`、`describe`、`restart`、`scale`、`suspend`、`secret.set`、`secret.delete`。按名字操作的指令，agent 会先确认服务 / 实例属于该目标。

## Secret

应用的敏感配置（数据库密码、第三方密钥）。决策见 [ADR-0003](../../adr/0003-k8s-only-action-trigger-secrets.md) 第 4 条：**值只保存在目标集群里，cyclops 只转发密文，不保存、也解不开。**

```text
录入的地方（浏览器 / CLI）                cyclops                     目标集群的 agent
用集群公钥加密每个值  ──密文──▶  校验权限、记下变量名  ──MQTT──▶  用私钥解开，写进 K8s Secret
                                 （不保存密文）                    <release>-cyclops-secrets
```

- **粒度**：按集群、命名空间和应用名定位。K8s Secret 叫 `<release>-cyclops-secrets`，在目标的 namespace 里，带 `cyclops.36node.com/app=<应用 id>` 标签；已经存在、但不是 cyclops 为这个应用建的同名 Secret，agent 拒绝改动。
- **集群密钥对**：agent 首次启动时生成（RSA-OAEP 3072），私钥存在 agent 所在 namespace 的 K8s Secret `cyclops-agent-keypair` 里。公钥随在线状态上报，cyclops 存在集群记录上。集群的「接入」页和 agent 启动日志都显示公钥指纹，接入时人工核对。
- **加密**：每个变量一个信封。随机 AES-256-GCM 密钥加密值，再用集群公钥加密这把密钥。集群、应用、namespace、release、变量名和录入时间是附加认证数据，密文挪到别的目标或别的变量名下解不开；信封只在录入后 10 分钟内有效，过了这段时间旧密文不能再重放（10 分钟内重放只会把值写成同一个密文里的值）。代码在 `@repo/agent-protocol/secret`（只用 WebCrypto），浏览器、CLI、agent 共用。
- **录入**：应用详情页的「Secret」一栏，或 `cyclops secret set|list|delete`（值从标准输入读，在终端里是不回显的输入，在本机加密）。使用 `--action create-only` 保存应用后，可以在第一次部署之前录入。录入后任何地方都看不到值，只能覆盖。界面要在 HTTPS（或 localhost）下才能加密。
- **cyclops 存什么**：`TargetSecret` 表里的变量名、修改人、修改时间；审计记录里也只有变量名。「已设置」以 agent 上报的为准（状态快照里带目标 Secret 现有的变量名，不含值）。
- **部署**：agent 将应用 Secret 的名称和校验值注入 `cyclops.secretName` 和 `cyclops.secretChecksum`。chart 可以通过 `envFrom` 引用该 Secret，并用校验值触发 Pod 的滚动更新。校验值是以 agent 私钥为密钥的 HMAC。
- **卸载与清理**：只卸载 Helm release 时保留应用 Secret。`deploy --action delete` 清理应用、所属 PVC 和应用 Secret。
- **个人令牌**：`cyclops secret` 使用 `/api/deploy/secrets`，按集群、命名空间和应用名定位。接口返回公钥和加密上下文，CLI 按这些信息加密。
- **仓库凭证**：由控制端按命名空间归属的账号同步到目标集群中，和应用 Secret 独立。见 [ADR-0014](../../adr/0014-app-secrets-registry-credentials-and-deletion.md)。

- **边界**：Secret 的值对目标集群里有权限读 Secret 的人、对 agent 是可见的；能发布这个应用的人可以让 chart 把值打印出来。这套设计保证的是 cyclops 不保存、也看不到值（库里、日志里、MQTT 上都没有明文）。它不能防住控制端被攻破：agent 是 `cluster-admin`、chart 的内容不受限（见下面「安全」的边界一条），攻破 cyclops 的人可以下发一个读 Secret 的 chart，也可以让之后录入的人用错误的公钥加密。所以公钥指纹要在接入时核对，需要更强的隔离时要收紧 agent 的 RBAC。

## 安全

- **broker**：用 cyclops 签的 JWT 认证（HS256，密钥 `MQTT_JWT_SECRET` 由 cyclops 和 EMQX 共用），按 token 里的 `acl` 授权，不回调 cyclops（[ADR-0008](../../adr/0008-mqtt-jwt-and-topic-root.md)）。agent 的用户名是 `agent:<envId>`，token 只允许订阅自己的 `cmd`、发布自己集群的上报；cyclops 给自己签的 token 收发这个前缀下的所有 topic。`acl` 最后一条都是拒绝全部，没列出的 topic（包括别的前缀）一律拒绝。
- **token**：有效期 25 小时。agent 用登记集群时拿到的凭证（`cya_`）在 `/api/agent/mqtt-token` 换，地址按约定从 broker 地址推出（`wss://<域名>/mqtt` → `https://<域名>/api/agent/mqtt-token`）；剩 1 小时时换新的，再正常断开重连。token 过期时 broker 断开连接。
- **集群**：先在 cyclops 登记拿到凭证，agent 才能换到 token；凭证可重新签发、吊销。吊销后立刻换不到新 token，cyclops 也立刻停止下发指令、丢弃这个集群的上报；已经发出的 token 最晚 25 小时后到期断开。
- **删除集群**：管理员在「接入」页[删除空集群的登记](../../specs/202612-03-cluster-access/spec.md)。服务端加行锁复查依赖，外键阻止并发写入孤立记录，删除和审计在同一事务提交。已签发的 MQTT JWT、保留消息和个人令牌范围绑定集群 ID，登记时按删除审计拒绝复用这个 ID。
- **过渡期**：EMQX 的认证链里 JWT 之后还有 HTTP 回调（`/api/mqtt/auth`、`/api/mqtt/acl`，带 `GATEWAY_AUTH_TOKEN`），给还没升级、直接拿 `cya_` 凭证当密码的 agent 用。所有 agent 都升级后去掉。
- **部署 API**：个人令牌（`cyp_`，[ADR-0006](../../adr/0006-ci-applies-apps-by-name.md)）按命名空间权限部署、管理 Secret 和查询部署状态。目标工作负载日志接口使用全局令牌（`CI_RUNNER_API_TOKEN`）。后台日志按登录会话授权。
- **目标归属**：一个集群里的一个目标只能属于一个应用，profile 里指定别的应用的 release / namespace 会被拒绝。看别的应用在这个目标上最近一次有结果的操作：部署（含进行中、超时）算占用，卸载了不算；只有失败的部署时，agent 还上报着这个目标（失败的安装留下了 release）才算占用，否则一次失败的尝试不会永远占着这个位置。
- **agent**：不能部署到系统 namespace 和它自己所在的 namespace。同名的 helm release 已经存在、但不是 cyclops 部署的（没有管理标签），部署和卸载都拒绝，不接管别的工具装的东西。一个集群里可以装多个 agent（各在自己的 namespace）：每个 agent 部署的 release 带 `cyclops.36node.com/agent=<agent 所在 namespace>`，只发现、只操作自己的。
- **边界**：部署 API 按令牌限制可操作的 Cyclops 记录。chart 的内容不受限，而 helm agent 是 `cluster-admin`，所以能发布应用的人事实上能在那个集群里做任何事；需要更强的隔离时要收紧 agent 的 RBAC。

## 失败处理

| 情况 | 行为 |
| --- | --- |
| broker 连不上 | 下发指令立刻失败（`BROKER_UNAVAILABLE`），只读页面不受影响 |
| 指令没送到 agent | 30 秒没有收到确认，部署记为失败，可以重试 |
| agent 收到了但没回结果 | 指令 5 分钟有效，再等 10 分钟没有结果记为超时 |
| 重复投递（QoS 1） | agent 按 requestId 去重，重发已有结果 |
| 集群离线或 90 秒没有状态上报 | 界面显示「状态未知」 |

## 验收

本机用 OrbStack 的 K8s 和 docker：`just e2e 0`–`6`（见 `tools/e2e/`）。阶段 5 是[观测数据通道](./observability.md)，阶段 6 是 GitHub Action 的脚本。阶段 3 用 `cyclops deploy --name` 在本地集群部署 Cyclops 自己。

## 界面上创建的应用

决策见 [ADR-0004](../../adr/0004-app-is-a-chart-in-a-namespace.md)。代码在 `services/deploy/app.ts`、`namespace.ts`，页面在 admin 的 `/apps`、`/clusters`、`/secrets`。

| 概念 | 存在哪 | 说明 |
| --- | --- | --- |
| 应用 | `App` 表 | id `app_xxxxxx`、名称、集群、命名空间、release 名、chart 的 `oci://` 地址、Helm values 的 YAML 原文 |
| 命名空间 | `ClusterNamespace` 表 | 「集群 × 名称」，个人或共享，带能用它的账号 |
| 一次部署 | `Release` + `Deployment` | 每次部署先写一条 `Release`：`appId` 是应用的内部标识 `app-xxxxxx`（协议里的名字不能有下划线），版本号 `r1`、`r2`……，profile 固定 `default`，带当时的 chart 版本和 values；再走上面的 `createDeployment` |

和 `.cyclops/` 应用的差别只有三处：

1. `createDeployment` 发现 `appId` 属于一个 `App` 时，在部署指令里带上 `policy`。agent 看到 `policy` 才会先建命名空间、渲染 chart 检查三条约束，并且不用 `--create-namespace`。
2. Secret 的目标直接取应用自己的 release 和命名空间，所以没部署过也能先录 Secret；部署时带上已经录过的变量名。
3. 回滚不是找「上一个版本」，而是按用户选的一条成功的部署记录，用那条 `Release` 里的 chart 版本和 values 再部署一次，并把 `App.values` 改回去。

状态、日志、服务操作沿用同一套 `TargetRef`（`appId` = 内部标识，`profile` = `default`）。

监控：`services/cyclops/app` 按 `cluster`、`namespace` 和 Pod 名前缀 `<release>-` 查容器指标（CPU、内存、容器启动时间的变化次数、网络）和告警实例。数据来自目标集群的 Alloy，经 agent 和网关写进控制端的 Prometheus，见[观测数据](./observability.md)。

### CLI 和 CI 按名称部署

决策见 [ADR-0006](../../adr/0006-ci-applies-apps-by-name.md)。代码在 `services/deploy/apply.ts`（接口逻辑）、`values-merge.ts`（三方合并）、`user-token.ts`（个人令牌），路由是 admin 的 `api/deploy/apps/apply`。

```text
CLI 或 CI（cyclops deploy --name）──个人令牌──▶ POST /api/deploy/apps/apply
  令牌范围 ∩ 账号的命名空间 ──▶ 按「集群 + 命名空间 + 名称」找 App
    没有：创建（release = 名称）
    有：mergeCiValues(当前 values, App.ciValues, 这次的 values, set)
  和最近一次成功的部署相同 ──▶ unchanged
  否则 ──▶ 写 Release rN（带 source、changes）──▶ createDeployment
  写回 App.values / ciValues / ciChartRef（按 valuesUpdatedAt 比较后写，冲突就重新合并）
```

- `App.ciValues` 和 `App.ciChartRef` 保存上一次提交的配置，作为合并基准。`(environmentId, namespace, name)` 唯一。来源信息单独保存在部署记录中。
- `UserToken`：只存 sha256，带账号、命名空间范围、过期时间、最近使用时间和可选的来源代码库。
- 版本号 `rN` 用「插入 + 唯一约束冲突重试」分配；写版本前先确认没有进行中的部署，下发失败时删掉刚写的版本。
- 应用通过后台或 `/api/deploy/apps/apply` 部署。
