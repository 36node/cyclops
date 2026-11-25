# 声明式部署与 agent：MVP 实施计划

> 状态：阶段 0–4 已完成（2026-11-25），验收脚本 `just e2e 0|1|2|3` 均通过；「本次不做」的部分另开计划
> 依据：[ADR-0002](../adr/0002-declarative-deploy-with-agents.md)
> 目标：在本机 OrbStack 上跑通「`.cyclops/` 声明 → 发布版本 → cyclops 下发 → agent 执行」，K8s（helm）和 docker（compose）两种环境都能部署成功；最后用仓库根目录的 `.cyclops/` 把 cyclops 自己部署成一个 UAT 实例。

## 迭代方式

每个阶段固定四步，不通过不进下一阶段：

1. **写验收脚本先行**：每阶段在 `tools/e2e/` 下有一个可重复执行的脚本，退出码 0 即通过。
2. **实现**。
3. **跑验收**：`just e2e <阶段>`；失败就改，直到通过。
4. **收口**：`just check` 通过后提交一个 commit（Conventional Commits），在本文「实施记录」里写一行与计划不同的地方。

本地环境约束：

- 所有 K8s 操作显式带 `--context orbstack` / `--kube-context orbstack`，脚本启动时校验 context，**拒绝在其他 context（如 `z-aliyun-*`）上执行**。
- 所有 docker 操作走 `orbstack` context。
- 本机 5000 端口被 macOS 占用，本地 OCI registry 用 `5001`。

## 本地拓扑

```text
宿主机（开发）
  cyclops-web   pnpm dev :3000（Next.js，instrumentation 里常驻 MQTT 客户端）
OrbStack docker（compose.dev）
  postgres :5432   emqx :1883 / ws :8083   registry:2 :5001（替代 Harbor）
OrbStack K8s
  namespace cyclops-agent: helm agent（本地构建镜像，pullPolicy Never）
                           → ws://host.docker.internal:8083
OrbStack docker
  compose agent 容器（挂 /var/run/docker.sock）→ ws://host.docker.internal:8083
```

已验证（2026-11-25）：OrbStack K8s v1.36 可用；helm 安装 chart 正常；本地构建的镜像 K8s 可直接用（`imagePullPolicy: Never/IfNotPresent`）；Pod 可通过 `host.docker.internal` 访问宿主机端口；`docker compose` 正常。

## 范围

**本次做**：协议、agent（两种模式）、cyclops 控制面（环境、版本、部署）、CLI、最小界面、cyclops 自举部署。

**本次不做**（ADR-0002 中保留，后续计划）：观测数据通道（gateway + Alloy + `cluster` 标签）、EMQX HTTP 认证 / ACL（MVP 用一份共享的 broker 账号密码，见下）、Secret 管理、旧链路（runner / Ansible / cluster 镜像）下线、监控页面多环境化。旧链路在本次保持不动，与新链路并存。

## 安全底线（MVP 也必须满足）

agent 持有 `docker.sock` / 集群权限，指令里又带 compose 内容，broker 一旦可被他人发布消息就等于远程执行。因此：

- 本地 EMQX、registry、postgres 的端口只绑 `127.0.0.1`（验证 Pod 仍能经 `host.docker.internal` 访问）；EMQX 关闭匿名，web 和 agent 用一份共享账号密码（ACL 留到后续）。
- helm agent 只在集群内运行（ServiceAccount）；开发时若在宿主机跑，必须显式指定 kube context，且只接受 `orbstack`。

## 关键设计（MVP 取舍）

- **制品**：chart 用 `helm package` + `helm push` 推到 OCI registry（本地 registry:2，线上 Harbor）；compose 文件和 `.cyclops/` 元数据随「版本」存在 cyclops 数据库里，下发时放进指令消息。和 ADR 的差异：compose 不单独打 OCI 制品，等需要时再改。
- **Environment（环境）** = 一个 agent 对应的目标（一个集群 / 一台 docker 主机），有 `type`（helm / compose）和在线状态。
- **profile** = `.cyclops/envs/<profile>.yaml`，如 `uat`、`prod`；部署请求 = 应用 × 版本 × 环境 × profile。helm release 名和 namespace 默认 `<app>-<profile>`，可在 profile 文件里覆盖。
- **执行**：helm agent `helm upgrade --install`（不 `--wait`），compose agent `docker compose -p <app>-<profile> up -d`；执行输出逐行回传，结束回传结果；状态从 K8s / docker 再查一次作为快照。
- **web 常驻 MQTT**：Next.js `instrumentation.ts` 启动时订阅 presence、result、log。MQTT 客户端挂在 `globalThis` 上（dev 模式下 instrumentation 和 route handler 可能是不同模块实例），消息处理全部幂等（按 requestId / deploymentId upsert）。
- **结果丢失兜底**：web 重启或断线期间的结果消息会丢。部署记录设超时；web（重新）连上时对未完成的部署向 agent 发 `status` 查询；agent 把每个部署的最终结果以 retained 消息保留在 `cyclops/env/<id>/deployment/<deploymentId>`。
- **compose agent 的路径**：agent 在容器里通过 `docker.sock` 调宿主 daemon，bind mount 路径按宿主解析。agent 工作目录以相同路径挂载（宿主与容器都是 `/var/lib/cyclops-agent`）。
- **本地 registry**：`helm push` / `helm pull` 带 `--plain-http`。
- **`@repo/mqtt`**：当前不支持遗嘱消息、MQTT 5、自定义 clientId，扩展它以支持这些选项，agent 和 web 共用。
- **依赖方向**：协议放 `packages/agent-protocol`（纯 Zod，无依赖）；`apps/agent` 与 MQTT 桥一样，作为例外允许直接用 `@repo/mqtt`；web 侧经 `@repo/services` 的新域 `deploy` 访问。

## 阶段

### 阶段 0：本地环境 + 自举风险探路

- `compose.dev.yaml` 加 `registry:2`（:5001），端口绑 `127.0.0.1`，EMQX 关闭匿名；`just local-up / local-down`。
- `tools/e2e/lib.sh`：context 守卫、等待工具函数。
- **探路（不经过 agent）**：本地构建 admin 镜像（standalone，arm64）和 db 迁移镜像；写 cyclops 的 helm chart（web + postgres + redis + emqx + 迁移 Job，`/health` 依赖 postgres 和 redis）；用 `helm --kube-context orbstack` 手工装进 `cyclops-uat`，确认 `/health` 200。后面的 agent 只是包装一条已验证可用的 `helm upgrade --install`。
- 验收 `e2e/0-env.sh`：postgres、emqx、registry 可连；`kubectl --context orbstack get nodes` Ready；手工安装的 cyclops `/health` 200。

### 阶段 1：协议 + agent

- `packages/agent-protocol`：topic 构造函数；指令（deploy / uninstall / status）、进度、结果、presence 的 Zod schema；协议版本号。
- `apps/agent`：连接 EMQX（LWT + retained presence），订阅 `cyclops/env/<id>/cmd`，按 requestId 去重、拒绝过期指令，执行 helm / compose 并回传；镜像含 node、helm、docker CLI + compose 插件。
- agent 的 helm chart（`apps/agent/chart`）和 compose 文件（`apps/agent/compose.yaml`）。
- 验收 `e2e/1-agent.sh`：两个 agent 都上线（presence=online）；用脚本直接发 MQTT 指令，compose agent 起一个 nginx、helm agent 装一个本地 chart，结果消息为 succeeded；停掉 agent 后 presence 变 offline。

### 阶段 2：控制面 + CLI

- Prisma：`Environment`、`Release`（app、version、type、元数据、chart 引用 / compose 内容）、`Deployment`（release × environment × profile、状态、日志）。
- `services/deploy`：登记环境、接收 presence、创建版本、发起部署、处理进度和结果。
- API：`POST /api/releases`、`POST /api/deployments`、`GET /api/deployments/:id`。
- CLI（`tools/cyclops-cli`）：`release`（读 `.cyclops/`，推 chart，登记版本）、`deploy --env --profile`、`status`。
- `apps/sample-app`：把 sample-app-cluster 的 chart 迁成带 `.cyclops/` 的样例应用（helm），另加一个 compose 样例。
- 验收 `e2e/2-deploy.sh`：CLI 发布 → 部署到 `local-k8s`（Pod Ready）和 `local-docker`（容器 running、HTTP 200）→ 部署状态 succeeded → 卸载后资源消失。

### 阶段 3：自举——用 cyclops 部署 cyclops UAT

- 阶段 0 的 cyclops chart 移到 `infra/helm/cyclops`，`infra/` 安装和 `.cyclops/` 共用同一个 chart。
- 仓库根目录 `.cyclops/`：`type: helm`，`envs/uat.yaml`。
- 验收 `e2e/3-self.sh`：先清掉阶段 0 手工装的实例 → 本地构建 cyclops 镜像 → CLI release → 经 agent 部署到 `local-k8s` 的 `cyclops-uat` → Pod Ready，`/health` 返回 200。

### 阶段 4：界面（排在自举之后，时间不够时优先保证阶段 3）

- 环境列表（类型、在线状态、最后心跳）。
- 应用部署页：各环境 × profile 的当前版本和状态、选择版本部署、部署日志。
- 顶栏环境切换器（一个环境时隐藏）。
- 验收：内置浏览器走一遍部署流程，截图确认。

## 实施记录

- 阶段 0：
  - cyclops chart 直接放在 `infra/helm/cyclops`（不等阶段 3 再移）；数据库迁移做成 web 的 initContainer（`prisma db push`），不用单独的 Job；chart 的密码首次安装时随机生成，升级沿用。
  - 手工 `helm upgrade --install` 到 `cyclops-uat`，`/health` 返回 200（postgres、redis 均 ok）。
  - `harbor.36node.com/36node/prisma-tools` 只有 amd64，本机经 Rosetta 运行，可用。
  - worktree 需要先 `pnpm install`，否则 `prisma generate` 失败。
  - 本地依赖用 compose 项目名 `cyclops-dev`（`just local-up`）；EMQX 开启账号密码后，本地跑 mqtt-producer / subscriber 需要设置 `MQTT_USERNAME`、`MQTT_PASSWORD`。
- 阶段 1：
  - 协议包还放了 `.cyclops/` 清单的 schema（`manifest.ts`），CLI 和 cyclops 共用。
  - `@repo/mqtt` 新增 `@repo/mqtt/connection`（MQTT 5、遗嘱消息、自定义 clientId），不读 `@repo/config`，原有单例 API 不变。
  - agent 的最终结果用 retained 消息发布在 `cyclops/env/<envId>/result/<requestId>`，cyclops 处理后清除；这同时解决了 web 重启期间结果丢失的问题，不需要单独的 `deployment/<id>` topic。
  - agent 镜像基于官方多架构 `node:22-alpine`，helm / kubectl / docker CLI 从官方工具镜像复制。原因：harbor 的 `common/node` 只有 amd64；本机容器内下载极慢（apk 装包超过 10 分钟）。
  - 环境不需要预先登记：agent 上线发 presence，cyclops 自动建环境记录（MVP 用共享账号，注册 token 流程留到做 ACL 时）。
  - helm agent 绑定 `cluster-admin`；`helm upgrade` 不带 `--wait`，就绪情况由 `status` 快照（解析 release manifest 里的工作负载）给出。
- 阶段 2：
  - CLI 放在 `apps/cli`（不是 `tools/cyclops-cli`）：它要进 pnpm workspace 才能用 `@repo/agent-protocol`，也是给应用仓库 CI 用的交付物。
  - 部署 API 在 `/api/deploy/{releases,environments,deployments}`，沿用现有的 `CI_RUNNER_API_TOKEN`（Bearer）。
  - 样例应用是新建的 `apps/sample-app`（helm）和 `apps/sample-app-compose`；`apps/sample-app-cluster` 属于旧链路，保持不动。
  - 环境是否在线 = presence 为 online 且 100 秒内有心跳，防止 cyclops 没收到离线消息时一直显示在线。
  - 部署超时：指令 5 分钟内有效；过期后再等 10 分钟没有结果，记为 `timeout`，不再挡住后续操作。
  - 一次部署从下发到 `helm upgrade` / `compose up` 返回约 2 秒（旧链路要拉 cluster 镜像、冷启动 Ansible）。
  - 本地开发：`just dev-web` 用 e2e 的配置启动 web；`.claude/launch.json` 里也配了同一个入口。
  - `services` 的集成测试需要 `DATABASE_URL` 指向 `cyclops` 库（compose.dev 建的库名），默认的 `cyclops-local` 不存在。
- 阶段 3：
  - 根目录 `.cyclops/` 直接引用 `infra/helm/cyclops`；镜像仓库和 tag 在发布时用 `cyclops release --set` 注入，profile 文件里不写镜像。
  - 经 cyclops 部署出的实例是 release `cyclops-uat`、namespace `cyclops-uat`（阶段 0 手工装的 release `cyclops` 已清掉）。
  - 修了一个阶段 1 的 bug：agent 的日志行号没有递增，cyclops 按 (requestId, seq) 去重后只存下第一行；补了单元测试，`2-deploy.sh` 也加了日志完整性检查。
- 阶段 4：
  - 导航新增「部署」分组：应用部署（`/deploy/apps`）、环境（`/deploy/environments`）。旧的「应用」页面属于旧链路，没有改动。
  - 环境切换器只在应用部署页显示，当前环境放在 URL 的 `?env=` 参数里（计划里设想的是路径前缀 `/e/<envId>/`；监控页面多环境化时再统一）。
  - 应用部署页的「工作负载」是每次刷新时向 agent 实时查询的（`status` 指令），不是部署时的快照。
  - 在内置浏览器里验证过：从界面部署 sample-app 到 local-k8s（约 10 秒后显示运行中 2/2）、查看执行日志、按环境过滤、环境列表。
- 收尾（复核后补的）：
  - cyclops chart 的 Secret 加了 `helm.sh/resource-policy: keep`：卸载不删 postgres 的 PVC，密码若重新生成会连不上旧库。`3-self.sh` 增加了「卸载后重新部署」的检查。
  - broker 连不上时，下发指令立刻报 `BROKER_UNAVAILABLE`（HTTP 503），只读接口不受影响；之前会一直挂住。
  - 声明式部署改为显式开启：`CYCLOPS_DEPLOY_ENABLED=true` 才显示导航里的「部署」并在启动时连 MQTT。现有部署不设这个变量，行为不变。
  - 已确认自举出来的 UAT 实例里 MQTT 监听正常启动、登录页可访问。
- 状态改为 agent 主动上报（纠正阶段 4 的做法，与 ADR-0002 一致）：
  - 原来应用部署页每次刷新都给 agent 发 `status` 指令，这是错的；已删除（`services/deploy/status.ts`）。
  - agent 每 5 秒检查一次自己管理的目标，状态有变化、或距上次上报超过 30 秒时，发布到 `cyclops/env/<envId>/state/<targetKey>`（retained）；部署 / 卸载结束后立刻上报一次；目标消失时上报「未安装」并清掉 retained。
  - agent 不保存「管理了哪些目标」：helm 模式给 release 打标签 `cyclops.36node.com/managed=true` 后用 `helm list` 发现，compose 模式看工作目录下的 project 目录。agent 重启、换 Pod 都不影响。
  - cyclops 把上报存进 `TargetState` 表（时间用收到的时间），页面和 `GET /api/deploy/targets` 只读库；环境离线或超过 90 秒没有上报时显示为状态未知。
  - `status` 指令保留在协议里，只有验收脚本直接查询 agent 时用。

## 已知问题和后续

下一步的计划：[迁移现有应用并下线旧部署链路](./2026-11-25-migrate-and-retire-runner.md)。

和 ADR-0002 的差异：

- **环境不需要注册 token**，agent 上线即出现；所有 agent 和 cyclops 共用一个 MQTT 账号，任何一个 agent 的凭证都能给其他环境发指令。上生产前必须做 EMQX 的按环境 ACL。
- compose 应用的内容存在数据库里随指令下发，没有打成 OCI 制品。

没有覆盖到的情况：

- 指令没有送达 agent（如下发瞬间 agent 重启）时，这个目标会被 `DeploymentInProgressError` 锁住约 15 分钟，目前没有取消操作。
- 环境是否在线用的是 agent 心跳里的时间，agent 与 cyclops 的时钟相差超过 100 秒会被显示为离线（目标状态已改用 cyclops 收到的时间，不受影响）。
- web 重启期间的执行日志会丢（结果不会丢）。

还不能离开本机使用：

- `apps/agent`、`apps/cli` 没有接入 `docker-bake.hcl`、release-please 和 CI；agent 的 chart 和 `compose.yaml` 默认引用的 `harbor.36node.com/cyclops/agent` 镜像还不存在。
- 根目录 `.env.example`、README 的本地开发说明没有更新：本地 EMQX 现在需要 `MQTT_USERNAME` / `MQTT_PASSWORD`（mqtt-producer、mqtt-subscriber 也受影响），新增变量 `CYCLOPS_DEPLOY_ENABLED`。
- `just local-up`（compose 项目名 `cyclops-dev`）和原有的 `just services-up`（项目名是目录名）用的是同一份 compose 文件，同时启动会端口冲突，需要统一。

