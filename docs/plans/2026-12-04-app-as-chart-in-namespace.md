# 应用 = 命名空间里的一个 chart：管理后台改版实施计划

> 状态：已上线并验证（2026-12-05），没做完的部分见最后的「实施记录」。
> 依据：[ADR-0004](../adr/0004-app-is-a-chart-in-a-namespace.md)（本次新增）；在 [ADR-0002](../adr/0002-declarative-deploy-with-agents.md)、[ADR-0003](../adr/0003-k8s-only-action-trigger-secrets.md) 的 agent 链路上改。
> 设计稿：已定稿（2026-12-04），九块画板：应用管理、新建应用、应用页、集群监控、集群页、凭证与 Secrets、镜像仓库、两种角色的菜单。

## 目标

1. 管理后台按设计稿改版：应用在界面上创建（名称、chart 地址、集群与命名空间、Helm values、Secrets），不再要求应用仓库有 `.cyclops/`。
2. 用一个真实应用走通：控制端在生产集群（`https://cyclops.example.com`），**崇明 UAT** 由新界面创建并部署到 stage 集群的 `u-admin` 命名空间，域名 `app-<应用 id 后 6 位>.36node.com`。
3. 这个应用在界面上的服务、日志、监控、警报、配置、版本、设置都接上真实数据，在内置浏览器里逐项验证。

## 这次确认过的做法

| 事项 | 做法 |
| --- | --- |
| 域名 | 控制端是 `cyclops.example.com`（已在用）。应用域名用 `*.36node.com`：随机主机名已实测能到 stage 的入口，证书由 cert-manager 按域名签 |
| chart 资源名前缀 | 今晚改 mekong-next 的 bus-chart，资源名带 release 前缀，发新 chart 版本（用户选定）。agent 的部署前检查对这一条强制执行 |
| 监控通路 | 按 ADR-0002 第 7 条接：生产开 cyclops 网关；生产 Prometheus 打开 remote-write 接收（会重启一次，用户已同意）；日志写生产 Loki；stage 装 Alloy，只采集 cyclops 管理的命名空间 |
| 认证服务 | 崇明 UAT 复用 stage 上 `chongming-next` 里现有的 stargate，两个密钥从那边的 Secret 用管道传过来，不显示 |
| 已有的东西 | stage 的 `chongming-next`（昨天用旧模型部署的）和旧 cyclops（`cyclops`、`cyclops-uat`）不动；新旧两种应用今晚并存 |
| 凭证 | 不显示、不读出任何值；不替用户在线上页面输入密码，浏览器验证前请用户自己登录一次 |

## 模型（契约，先定）

| 概念 | 定义 |
| --- | --- |
| 应用 | 一个 helm chart 在一个集群的一个命名空间里的一次安装。id 是 `app_` 加 6 位小写字母数字，创建前就生成；名称由用户填，可以重名 |
| release 名 | `<名称>-<id 后 6 位>`，创建后不变 |
| 命名空间 | 隔离和权限的单位。每个账号在每个集群有一个个人命名空间 `u-<账号>`，第一次用到时创建；能用一个命名空间的账号能看到并操作里面全部应用。共享命名空间（多账号）只建表和运维界面，团队功能以后做 |
| 配置 | Helm values 的 YAML 原文，存在应用上；每次部署把当时的 values 和 chart 版本记在部署记录里，回滚按记录重放 |
| 应用 Secrets | 沿用现有机制：值用集群公钥加密，只存在集群里的 `<release>-cyclops-secrets`。设计稿上写的 `<release>-secrets` 改成这个现有名字，不另起一套 |
| 共享 Secrets、仓库凭证 | 挂在「集群 × 命名空间」上。共享 Secrets 存进 `shared-secrets`；仓库凭证由 agent 在拉 chart 时按仓库地址匹配 |
| 角色 | 平台运维：能看集群监控、管命名空间。普通用户：只看到应用管理、凭证与 Secrets、镜像仓库 |

chart 的约束，由 agent 在部署前用 `helm template` 检查，不通过就拒绝并说明哪一条：

1. 只能有命名空间级的资源，不能有 Namespace、ClusterRole 这类集群级资源。
2. 资源不能写别的命名空间。
3. 资源名以 release 名开头。

agent 不再用 `--create-namespace`：命名空间由 agent 按指令先建好并打上管理标签，受保护的命名空间仍然拒绝。

## 步骤

按顺序做；前五步是崇明 UAT 这条线必须有的，后面是把设计稿剩下的部分补齐。每一步的验证通过才算完成。

| 步骤 | 内容 | 验证 |
| --- | --- | --- |
| P1 契约 | Prisma 加表（只加不改：`App`、`ClusterNamespace`、`NamespaceSecret`）。`Deployment` 不改：每次部署生成一条 `Release` 存当时的 chart 版本和 values，沿用现有链路；agent 协议加可选字段（部署前检查、建命名空间、读 chart 默认值），协议版本不变，旧目标照常工作 | `just gen`、协议和 services 的单元测试 |
| P2 chart | mekong-next 的 bus-chart 加资源名前缀（开关控制，关掉时渲染结果和现在逐字一致），发新版本到 Harbor | 打开开关后 `helm template` 的每个资源名都以 release 名开头，没有集群级资源；关掉时和基线 diff 为空 |
| P3 agent | 部署前检查；建命名空间；按 release 标签发现服务（不再要白名单）；读 chart 默认值；共享 Secrets 和仓库凭证的指令 | agent 单元测试；对样例 chart 的三条约束各有一个被拒绝的用例 |
| P4 业务层 | `services/deploy` 加应用、命名空间、部署、回滚、values、Secrets 的函数；`services/cyclops` 加按应用查询的指标、日志、警报（都带 `cluster`、`namespace` 和 release 前缀） | 单元测试；`just check` |
| P5 界面（应用线） | 新菜单；应用管理、新建应用（三个标签页、全屏 values 编辑器）、应用页七个标签页 | 本地起 admin，在内置浏览器里对照设计稿逐页看 |
| P6 界面（其余） | 集群监控、集群页（概览、节点、存储、警报、应用、命名空间、接入）、凭证与 Secrets、镜像仓库改版、两种角色的菜单 | 同上 |
| P7 上线 | 构建 `pilot-<哈希>` 镜像；升级生产控制端（开网关）；生产 Prometheus 开 remote-write；升级 stage 的 agent 并装 Alloy | 见下面「会改动集群的操作」和「上线后的验证」 |
| P8 崇明 UAT | 在新界面创建应用、录 Secrets、部署到 stage 的 `u-admin` | 见「上线后的验证」 |
| P9 文档 | ADR-0004、`docs/specs/current`、术语表、应用部署架构文档、runbook；本文的实施记录 | `just check`（含文档链接检查） |

来不及做完的步骤会在实施记录里写明停在哪里，不会说成完成。

## 会改动集群的操作（全部在这里）

| 位置 | 操作 | 回退 |
| --- | --- | --- |
| Harbor | 推 `admin`、`db`、`agent`、`gateway` 的 `pilot-<哈希>` 镜像；推 bus-chart 的新版本到 `mekong-next/charts` | 删 tag |
| 生产 `cyclops` | `helm upgrade cyclops`：新镜像、开网关、配置 Prometheus / Loki 地址；数据库只加表加列 | `helm rollback cyclops`；新表留着不影响旧版本 |
| 生产 `monitoring` | 给 Prometheus 打开 remote-write 接收（Prometheus 重启一次） | 关掉这个开关，再重启一次 |
| stage `cyclops-agent` | `helm upgrade cyclops-agent`：新镜像、网关地址、开 Alloy | `helm rollback cyclops-agent` |
| stage `u-admin` | agent 新建这个命名空间，部署崇明 UAT 一个 release（含它自己的数据库和 redis） | 在 cyclops 里卸载，删 PVC 和命名空间 |

不碰生产的其他命名空间，不碰 stage 上现有的任何命名空间（只读取 `chongming-next` 里 stargate 的两个密钥，用管道传递）。清单之外的改动会先停下来问。PR #19 不合并。

## 上线后的验证

每一项都在内置浏览器里看 cyclops 的页面，再用 `kubectl --context stage-cluster` 对一遍。

| 项 | 通过标准 |
| --- | --- |
| 创建并部署 | 应用管理里出现崇明 UAT，状态运行中；`helm -n u-admin list` 有 `chongming-uat-<后 6 位>`，资源名都带这个前缀 |
| 访问 | `https://app-<后 6 位>.36node.com/` 证书有效，返回登录页或跳转 |
| 服务 | 服务和实例的名字、数量、就绪状态和 `kubectl get pods` 一致；重启一个服务后 Pod 换新 |
| 日志 | 页面上的日志和 `kubectl logs` 对得上 |
| 监控 | CPU、内存、重启次数、网络四张图有数据，数值和 stage 的 Prometheus 同一时刻的查询接近 |
| 警报 | 页面能列出和这个应用有关的警报；没有时显示空状态而不是报错 |
| 配置 | 改一项 values 后保存并部署，helm revision 加一，渲染结果里对应的值变了 |
| 版本 | 操作记录里有每次部署；回滚到上一条后 values 回到上一版 |
| Secrets | 只显示名称；改一个值后重新部署，Pod 重启 |
| 约束 | 用一个带 ClusterRole 的 chart 试着部署，被拒绝，集群里没有变化 |
| 旧应用 | 昨天的 `chongming-next` 仍然在线，状态正常 |

## 不在这次范围里

- 团队和成员管理（共享命名空间只有运维界面）。
- agent 改用按命名空间受限的身份执行 helm（现在仍是 `cluster-admin`，靠部署前检查约束）。ADR-0004 里记为下一步。
- 镜像仓库页「正在使用的应用」对平台以外的仓库的统计。
- `.cyclops/` 和 CLI 的发布命令：保留，不作为创建应用的入口；是否删除另行决定。

## 实施记录

### 完成的步骤（2026-12-04 晚到 12-05 早）

P1 到 P9 都做了，下面「没做完的」除外。

- 镜像：`harbor.36node.com/cyclops/{admin,agent}:pilot-xxxxxxx`、`{db,gateway}:pilot-xxxxxxx`；chart：`oci://harbor.36node.com/mekong-next/charts/bus-chart:3.2.0-pilot.4`（mekong-next 的改动是提交 `8976532`，已并入 36node-mekong/mekong-next 的 PR 159）。
- 生产 `cyclops`：helm revision 5（web 镜像后来换成 `pilot-xxxxxxx`），开了网关，配了 Prometheus / Loki 地址和 `CYCLOPS_LOCAL_CLUSTER_ID=k8s-prod`。
- 生产 `monitoring`：Prometheus 资源上用 `kubectl patch` 打开了 `enableRemoteWriteReceiver`。这一项已补进 36node/cluster 仓库的 `kube-prometheus` role 和 `prod-cluster` 的 inventory（PR 182，提交 `6788f87`），合并后再部署不会被改回去。
- stage `cyclops-agent`：helm revision 5，`gateway.url`、`alloy.enabled=true`、`alloy.namespaces=u-.*`，Alloy 镜像改从 Harbor 的 `docker-io` 代理项目拉（直接拉 Docker Hub 十分钟没拉下来）。
- 崇明 UAT：应用 `app_mgxmyl`，release `chongming-uat-mgxmyl`，stage 的 `u-admin`，域名 `https://app-xxxxxx.example.com`。四个 Secret 在界面上登记了名字，值用管道从 `chongming-next` 的 Secret 传进来（数据库密码是新生成的），没有显示过。

### 上线后的验证结果

| 项 | 结果 |
| --- | --- |
| 创建并部署 | 通过。状态运行中；`helm -n u-admin list` 有 `chongming-uat-mgxmyl`；15 个资源名都以它开头 |
| 访问 | 通过。Let's Encrypt 证书有效，`/` 跳到 `/login`，`/login` 返回 200 |
| 服务 | 通过。3 个服务、6 个定时任务和 `kubectl get pods` 一致；重启 admin-web 后 Pod 换新 |
| 日志 | 通过。页面内容和 `kubectl logs` 一致 |
| 监控 | 通过。四张图有数据；内存 admin-web 约 130 MiB、postgresql 约 40 MiB、redis 约 7 MiB，和 `kubectl top` 同一时刻的 125 / 40 / 7 接近。stage 没有单独对 Prometheus 查询，用 `kubectl top` 代替 |
| 警报 | 通过。没有警报，显示空状态 |
| 配置 | 通过。改 `adminWeb.env.TITLE` 后保存并部署，helm revision 1 → 2，Deployment 里的值变了 |
| 版本 | 通过。回滚到 r1 后 helm revision 3，值回到原来的，「配置」里的 values 也改回去了 |
| Secrets | 通过。只显示名称；加一个测试变量后重新部署（revision 4），admin-web 的 Pod 换新，原有四个值没有被动到；测试变量已删 |
| 约束 | 通过。用 `bitnamicharts/metrics-server`（带 ClusterRole，并且往 `kube-system` 写 RoleBinding）部署，agent 拒绝并逐条列出原因，集群里没有任何变化；测试应用已删 |
| 旧应用 | 通过。`chongming-next` 的 6 个 Pod 仍在运行 |

### 验证中发现并已修的问题

- 首次部署前 Secrets 面板报「版本缺少 chart 引用」；只有预发布版本的 chart 读不到默认值（已随 `pilot-xxxxxxx` 上线）。
- 新建页手填的版本号会被版本查询清空，结果只创建不部署；应用列表和应用页把定时任务算进了服务数 / 实例数。这两处已修，随 `admin:pilot-xxxxxxx` 上线（生产 `cyclops` helm revision 5），在线上页面验证过。

### 没做完的

- 共享 Secrets 和仓库凭证：2026-12-05 随 `agent:pilot-xxxxxxx`（stage `cyclops-agent` helm revision 6）和 `admin:pilot-xxxxxxx`（生产 `cyclops` helm revision 6）上线。线上页面验证过：在 stage 的 `u-admin` 添加一个测试用的共享 Secret，集群里出现带管理标签的 `shared-secrets`、内容和录入的一致，删除后 Secret 被删掉；没有命名空间凭证时，崇明 UAT 的 chart 默认值仍能读到（沿用 agent 上的凭证）。仓库凭证的录入见下面「仓库凭证也用于拉镜像」一条；「命名空间凭证优先、能拉私有 chart」只在本机对一个带密码的临时仓库验证过 helm 的 `--registry-config`。旧版 agent 不认识新指令，不会回应：页面等几秒后把状态显示成「未知」，写入会超时，所以升级顺序是先 agent、后 admin。
- 命名空间由录入应用 Secret 先建出来时没有打管理标签（由部署、或由录入共享 Secret / 仓库凭证建出来时有）。`u-admin` 现在就没有这个标签；不影响采集（Alloy 按名字过滤）。
- 旧的服务操作接口（日志、重启等）还没有按命名空间检查权限，只在新的应用入口上检查。
- chart 版本列表原来只对已配置读取的 Harbor 项目可用。2026-12-05 按 [ADR-0005](../adr/0005-no-built-in-registry.md) 改成由 agent 去问仓库，并去掉了「镜像仓库」页，随 `agent:pilot-xxxxxxx`（stage `cyclops-agent` helm revision 7）和 `admin:pilot-xxxxxxx`（生产 `cyclops` helm revision 7）上线。线上页面验证过：崇明 UAT 的版本页和新建页都列出 bus-chart 的四个版本（`u-admin` 没有命名空间凭证，走的是 agent 上的集群默认凭证），菜单里没有「镜像仓库」，登录后打开 `/resources`、`/api/tasks` 得到的和任意不存在的路径一样，是「找不到页面」。**没有在线上验证的**：打开应用页后立刻点日志 / 重启不被版本查询卡住（版本查询约一秒就回来，手工点不进这个窗口；只确认了日志页能正常打开）；新建页切换命名空间不改已选的版本（当前账号只有一个命名空间可选，只有单元测试）；命名空间凭证优先于集群默认凭证读版本列表（只有单元测试）。
- 仓库凭证也用于拉镜像（2026-12-05）：agent 把凭证 Secret 登记到命名空间 `default` 服务账号上，随 `agent:pilot-xxxxxxx` 上线。2026-12-05 在 stage 的 `u-admin` 实测：在页面上加一条 `ghcr.io` 的凭证后，集群里出现带管理标签的 `cyclops-registry-credentials`（dockerconfigjson），`default` 服务账号的 `imagePullSecrets` 登记了它；之后新建的崇明 UAT 定时任务 Pod 自动带上这条凭证并正常跑完（它的 Harbor 镜像节点上已有缓存，没有真的触发拉取）；一个不指定拉取凭证的一次性 Pod 拉下了匿名拉不到的私有镜像 `ghcr.io/zzswang/cyclops-pull-test:1`（事件里是 Successfully pulled）。在页面上删除这条凭证后，Secret 被删掉，服务账号的 `imagePullSecrets` 回到空，崇明 UAT 不受影响。**还没验证**：凭证不匹配的仓库在没有节点缓存时仍能照旧拉取；Docker Hub；用命名空间凭证拉私有 chart 和读版本列表。
- 镜像推送任务、runner、队列、任务表和控制端的 Harbor 配置已删除（2026-12-05，ADR-0005），随 `admin:pilot-xxxxxxx`、`db:pilot-xxxxxxx` 上线。生产库的 `Task`、`TaskLog` 两张表上线前是空的，升级后已不存在；线上本来就没有部署 runner。Redis 现在只剩健康检查在用，去留未决。根目录 `.env.example` 里的 `HARBOR_*`、`SHARE_PATH`、`UPLOAD_SIZE_LIMIT`、`BULL_QUEUE_NAME`、`CYCLOPS_CONTAINER_REGISTRY_CONFIG_PATH` 还没删（要手工删）。
- 工具 / 消息模块删除、各页面对齐设计稿（2026-12-05）：随 `admin:pilot-xxxxxxx` 上线（生产 `cyclops` helm revision 8，只换 admin 镜像）。线上看过应用列表、崇明 UAT 的服务 / 监控 / 日志 / 配置 / 版本、集群总览、`k8s-stage` 的概览 / 节点 / 存储、凭证页，有真实数据时显示正常。**没有在线上验证的**：任何写操作、新建应用、集群页的警报 / 应用 / 命名空间 / 接入 tab、深色。
- 集群总览卡片的告警数改成按告警实例算（2026-12-05，`789116a`）：`pilot-xxxxxxx` 上线后线上标题 32 条、k8s-prod 卡片 8 条，标题是实例数、卡片是规则数。随 `admin:pilot-xxxxxxx` 上线（生产 `cyclops` helm revision 9），`/health` 正常。上线后在线上核对过：标题 32 条告警中，k8s-prod 卡片 32 告警中 / 1 判定中，警报表 33 行（32 + 1，全是 k8s-prod），k8s-stage 卡片 0，三处一致。
- 根目录的环境变量示例文件从 `.env.example` 改名为 `env.example`（2026-12-05，用户决定）：全局的权限规则拦所有 `.env.*`，改名后 agent 才能读写它。同时删掉了代码已不再读取的变量；下面几条里「`.env.example` 要手工删」的说法到此作废。
- mqtt-producer、mqtt-subscriber 两个 MQTT 桥已删除（2026-12-05，用户决定不留）：线上本来就没有部署，这次删除不涉及上线。连带删掉 `@repo/mqtt` 里只给桥用的收发函数、`@repo/loki` 的 `lokiPush`、`MQTT_CLIENT_ID`。根目录 `.env.example` 里的 MQTT Producer / Subscriber 两段、`MQTT_CLIENT_ID`、`CYCLOPS_MESSAGE_STREAM_CONFIG_PATH` 还没删（要手工删）。
- 界面小问题（2026-12-06 处理，未上线、未在浏览器里看过）：「配置」里的 Helm values 输入框不再随内容撑高；应用页的重启加了确认框，旧的 `/deploy` 页的重启、回滚、卸载也加了。另外两条在 12-05 的改版里已经不存在：应用页的 Secrets 表不再有「最新版本没有声明」（这句只留在旧 `/deploy` 页，那里的应用确实由版本声明 Secret），应用监控图的纵轴已经隐藏。
- agent 仍是 `cluster-admin`（见「不在这次范围里」）。

## 应用的历史日志（2026-12-05）

应用「日志」页加了历史模式，查 Loki 里保存的 Pod 日志（提交 `f4bb760`、`ce1cc98`）。行为见 [应用管理的规格](../specs/current/apps/index.md)。写这段时还没有上线；本地用生产 Loki 里 chongming-uat 的真实日志验证过查询、翻页、关键字和两种「没有采集」的提示，服务筛选、「已不存在」标记和重构后的实时模式要上线后在有 agent 状态的应用上再看。生产集群自己的 Pod 日志没有采集进 Loki，这次没有处理。

上线记录（2026-12-05）：用户同意后随 `admin:pilot-xxxxxxx` 上线，生产 `cyclops` helm rev 10（只换 web 镜像），`/health` 200，崇明 UAT 的 Pod 没有变化。线上在 chongming-uat 上核对过：实时模式照常；历史模式近 24 小时首页 500 行、可以继续往前翻；服务筛选选 redis 只出 `chongming-uat-mgxmyl-redis-0` 的 59 行并到头；实例下拉 32 个里 23 个标了「（已不存在）」。设计稿已补：应用页画板的「日志」页加了实时/历史切换，另加一块画板放没有日志时的三种提示。

## 日志筛选框合并、只列登记的集群（2026-12-05 追加，已随 pilot-xxxxxxx 上线）

用户看了线上之后提的两点，提交 `d5970ce`、`ec35322` 和一个小修正：

- 应用「日志」页：服务和实例合成一个单选下拉（`log-scope.tsx`）。选服务看它的全部实例，选实例只看这一个，选中的前面打对勾，不再有「某服务的全部实例」这一项。时间范围（历史）和行数（实时）改成「下载」旁边的图标菜单。历史模式每个服务最多列 5 个已不存在的实例，认不出服务的实例列在「其他实例」下面。
- 「集群监控」不再出现没有登记的 k8s-prod，界面上也不再有「管理集群」字样。这张卡片来自 `fb9f396`（2026-12-02，多集群监控），不是用户要求的。`resolveMonitoringView` 现在只列登记的集群；`CYCLOPS_LOCAL_CLUSTER_ID` 保留为内部配置（没有 `cluster` 标签的数据属于谁），登记的只有一个集群、而它不是 Prometheus 所在的那个时仍按集群标签查，否则所在集群的数据会混进来。后果：prod-cluster 自己的节点、告警、Ceph 存储在界面上不再显示，除非给它登记 agent。
- 本地核对（连生产 Prometheus / Loki，只读）：集群页只有 k8s-stage 一张卡片，11 个节点、0 条告警，标题「1 个集群」；合并后的下拉在实时和历史下都按「服务 + 缩进的实例」列出，选服务后只查这个服务；图标菜单换时间范围生效。没有核对到：历史下拉里「（已不存在）」只列 5 个和「另外 N 个」那一行（打开下拉时 Loki 的实例列表还没回来），上线后先看这个。
- 文档里「管理集群」仍作为基础设施术语保留（multi-cluster.md、手册），只是界面不再显示。

## 日志页按设计稿重做（2026-12-05 追加，已随 pilot-xxxxxxx 上线）

设计稿（画布里的「应用 · 日志」和窄屏那一张）定下来之后照着改的：

- 工具条只留筛选框（默认「全部服务」，约 180px）和关键字框（约 260px，不占满一行），最右边一个齿轮。
- 齿轮菜单收纳：日志来源（实时 / 历史）、行数或时间范围、暂停刷新（只有实时）、下载。原来的「实时 / 历史」分段按钮、图标菜单、暂停和下载按钮、历史的「搜索」按钮都去掉了（历史仍然回车搜索）。
- 界面上的服务名和实例名去掉「release 名-」前缀（`chongming-uat-mgxmyl-admin-web` 显示成 `admin-web`）；查询、下载的内容仍然是完整的名字。
- 日志行不再横向滚动：时间和实例在左，内容在右、长了折行；日志区按容器宽度（640px 以下）改成上下排。日志区高度在 320 到 560px 之间，超过在里面滚动。
- 底下一行状态：`实时 · 最近 200 行 · 每 3 秒刷新 · 最新的在下`、`历史 · 最近 24 小时 · 已显示 N 行 · 最新的在上`，「加载更早的」跟在后面。

- 实时读取上一次还没返回就不再发下一次（agent 慢的时候请求不会越积越多）；实时的关键字按界面上显示的内容筛。
- 没有部署的应用在实时里只有齿轮和一句说明，带一个「看历史日志」按钮。

本地核对过（正式构建，连线上的 Loki 只读）：宽、窄两种宽度的排法，齿轮菜单和筛选框的内容，去前缀的名字，已不存在的实例，暂停刷新，没部署和命名空间没采集两种状态，以及请求挂着 20 秒时菜单仍然能点开。没有核对的：实时日志行的样子和行数切换（本地没有真的 agent，读不到实时日志），「看历史日志」按钮，上线后先看这几项。

`next dev` 下只要有 server action 没返回，页面上所有弹层都定位不出来（和这次改动无关，正式构建没有这个现象），本地看日志页用 `next build` + `next start`。

上线后在 chongming-uat 上看过（pilot-xxxxxxx，2026-12-05）：实时日志行和去前缀的名字、行数切换、齿轮菜单、切到历史；历史筛选框里每个服务最多列 5 个已不存在的实例，后面有「另外 14 个已不存在的实例没有列出」，已删掉的工作负载的实例列在「其他实例」下；集群监控只列 k8s-stage。没看的：「看历史日志」按钮（线上没有未部署的应用）、窄宽度。

## 实时日志按时间合并（2026-12-05 追加，agent 已升级到 pilot-xxxxxxx）

以前看整个应用或一个服务的实时日志时，agent 对每个 Pod 各跑一次 `kubectl logs --tail=N`，按到达顺序拼起来：界面上一个实例一段，行数是各实例 N 行之和。现在 agent 把各实例的行按行首的时间戳排好，只回最新的 N 行（`apps/agent/src/executors/log-merge.ts`）。持续跟随（`followSeconds > 0`）仍然来一行发一行。只看一个实例时不变。

这是 agent 的改动，要发新的 agent 镜像并升级集群里的 agent 才生效；admin 不用改。

上线后在 chongming-uat 上看过（agent pilot-xxxxxxx，stage-cluster 的 cyclops-agent helm rev 8，2026-12-05）：「全部服务」「最近 200 行」正好 200 行，时间从早到晚，4 个实例的行交错在一起。
- 实时日志区停在底部时跟着新日志往下滚；往上翻了就不动，翻回底部再继续跟（已随 pilot-xxxxxxx 上线，prod cyclops helm rev 12；线上看过：打开在底部，刷新后仍在底部，往上翻后两次刷新都没被拉回去）。
