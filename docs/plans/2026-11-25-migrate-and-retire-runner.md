# 迁移现有应用并下线旧部署链路：实施计划

> 状态：代码部分已在分支上完成（2026-11-25），本机验收通过（`just e2e 0`–`4`）。**线上应用的盘点和迁移（M0、M5）没有做，CI 改动（M1、M4）没有在 CI 上跑过**。在真实应用迁完之前，这个分支不能合并：旧的部署链路已经删除。详见文末「实施记录」。
> 依据：[ADR-0002](../adr/0002-declarative-deploy-with-agents.md)；前一步：[MVP 实施计划](./2026-11-25-agent-deploy-mvp.md)（新链路已在本机跑通，与旧链路并存）
> 目标：所有应用改用 `.cyclops/` + agent 部署，然后删除旧链路（runner、Ansible playbook 部署、cluster 镜像里的应用、相关代码和配置）。仓库净减少代码是本计划的完成标志之一。

## 现状

新旧两条链路并存，仓库比 MVP 之前多了约 5500 行，旧链路一行没删：

| | 旧链路 | 新链路 |
| --- | --- | --- |
| 声明 | `Application` 表里的 playbook 配置 + cluster 仓库里的 playbook / chart | 应用仓库的 `.cyclops/` |
| 触发 | 界面按钮、webhook（`/api/hooks/<token>/deploy`） | 界面按钮、CLI（`/api/deploy/*`） |
| 执行 | BullMQ → runner → DinD → cluster 镜像 → Ansible → helm | MQTT → 环境里的 agent → helm / compose |
| 状态 | admin 直接访问 K8s API | agent 主动上报，存 `TargetState` |
| 功能 | 部署 / 卸载、服务列表、实例详情、日志、服务启停、CronJob 开关、变量覆盖、操作日志、webhook、配置审计 | 部署 / 卸载、工作负载就绪数、执行日志 |

最后一行是关键：**新链路功能比旧链路少很多**，这是下线旧链路之前要补齐的主要工作。

还有一个现成的迁移对象：**cyclops 自己的 CI 已经在用旧链路部署自己**（`ci.yml` 的 Deploy stage：upsert 应用配置 → 取 webhook token → 触发 playbook，带镜像 tag 覆盖）。它是第一个试点。

## 原则

- **先补齐，再迁移，最后删**。每删一块之前，要有数据证明没人在用（见各阶段的「下线条件」）。
- **每个应用可以单独回退**。新链路用和旧链路相同的 helm release 名和 namespace 接管（`.cyclops/envs/<profile>.yaml` 里显式写 `release`、`namespace`），`helm upgrade --install` 会直接升级已有 release；出问题时旧 playbook 还能对同一个 release 再部署一次。
- **迭代方式沿用 MVP**：每阶段先写验收脚本或验收清单，通过后提交；本机 OrbStack 验证通过后再上 stage 集群。
- 删除代码的提交用 `refactor` / `chore`；改变行为的用 `feat` / `fix`。

## 阶段总览

| 阶段 | 内容 | 产出 |
| --- | --- | --- |
| M0 | 盘点 | 应用清单、迁移顺序、每个应用的特殊点 |
| M1 | 新链路可以发布到真实环境 | agent / CLI 进 CI，镜像和 chart 在 Harbor |
| M2 | 安全 | 按环境的 MQTT 认证和 ACL、环境注册、WSS 入口 |
| M3 | 功能对齐 | 新链路覆盖旧「应用」页面的功能 |
| M4 | 试点：cyclops 自己的 CI 部署 | CI 改用 CLI，PR 预览环境走新链路 |
| M5 | 逐个迁移应用 | 所有应用在新链路上，旧 `Application` 记录清空 |
| M6 | 下线旧链路 | 删除 runner、playbook 部署代码、cluster 样例等 |

M1、M2、M3 可以并行；M4 依赖 M1、M2 和 M3 里的「CI 触发」「变量覆盖」；M5 依赖 M3 全部；M6 依赖 M5。

## M0：盘点

本仓库里只能看到样例应用和 cyclops 自己，真实应用的 playbook 在 cluster 仓库，需要先列清楚。

- 导出线上 cyclops 的 `Application` 表：应用 id、namespace、inventory（对应哪个集群）、site、extraVars、受管服务列表。
- 对每个应用看它的 playbook 除了 `helm upgrade` 还做了什么（建 namespace 以外的前置任务、vault 变量、等待条件、外部 chart）。这些要分别对应到：helm hook、Secret 方案（M3）、`values`。
- 统计最近 30 天每个应用的部署次数和触发方式（界面 / webhook），决定迁移顺序：先低频、无 vault 变量的。
- 确认环境清单：`stage-cluster`、`prod-cluster`、另外两台 docker 主机，各自的环境 id；中心 cyclops 和 EMQX 放在哪个集群、用什么域名。

**产出**：本文件末尾的「应用清单」表填完。**验收**：每个应用都有明确的迁移顺序和特殊点说明。

## M1：新链路可以发布到真实环境

MVP 里 agent 和 CLI 只在本机构建，默认引用的 Harbor 镜像还不存在。

- `apps/agent`：加入 `docker-bake.hcl`、release-please 配置、CI 镜像构建和指纹。多架构（amd64 为主）。
- agent 的 helm chart 推到 Harbor OCI（`oci://harbor.36node.com/cyclops/charts/cyclops-agent`），版本跟随 agent 发版。
- `apps/cli`：打成一个镜像（内含 `helm`），应用仓库的 CI 用 `docker run` 调用；同时保留 `pnpm --filter cyclops-cli` 的本地用法。
- cyclops chart（`infra/helm/cyclops`）补上 ingress、资源限制、外部 postgres / redis / emqx 的生产配置，推到 Harbor OCI。
- 统一本地开发入口：`just services-up` 和 `just local-up` 合并为同一个 compose 项目；更新 `.env.example`（`MQTT_USERNAME`、`MQTT_PASSWORD`、`CYCLOPS_DEPLOY_ENABLED`）和 README。
- 写 runbook：`docs/runbooks/agent.md`（在集群 / docker 主机上安装 agent）。

**验收**：在 stage 集群用 Harbor 上的 chart 和镜像装一个 agent，cyclops 里看到环境在线；用 CLI 镜像从一个应用仓库的 CI 里发布并部署 sample-app。

## M2：安全

MVP 里所有 agent 和 cyclops 共用一个 MQTT 账号，任何一个 agent 的凭证都能给其他环境发指令。上真实环境前必须改。

- **按环境的认证和 ACL**：EMQX 的认证和授权委托给 cyclops 的 HTTP 接口。每个 agent 一份凭证，只能订阅 `cyclops/env/<自己>/cmd`、发布 `cyclops/env/<自己>/{presence,state,log,result}/#`；cyclops 用单独的服务账号。
- **环境注册**：在 cyclops 里新建环境生成一次性注册 token，安装 agent 时带上，换成该 agent 的长期凭证；支持吊销。取消「agent 上线即自动出现」。
- **入口**：EMQX 通过 ingress 暴露 MQTT over WSS（443），agent 只出站。
- **agent 权限**：helm agent 现在绑定 `cluster-admin`。至少限制为不能改 `kube-system` 和 agent 自己所在的 namespace；是否进一步收紧到「只能管理 cyclops 创建的 namespace」在本阶段定。
- **审计**：部署、卸载、环境的增删、凭证吊销写入 `ConfigAuditLog`，带操作人。
- **部署 API token**：从全局的 `CI_RUNNER_API_TOKEN` 改为按应用签发（复用现有 `ApplicationHook` 的加密存储方式），一个应用的 CI token 不能发布或部署别的应用。

**验收**（写成 `tools/e2e/` 脚本）：用环境 A 的凭证向环境 B 的 `cmd` 发布被 broker 拒绝；吊销后的 agent 连不上；没有注册的 envId 连不上；用应用 A 的 token 发布应用 B 返回 403。

## M3：功能对齐

旧「应用」页面的功能逐项在新链路上实现。能力通过 agent 指令提供，指令集仍然是固定的、参数用 Zod 校验。

| 旧功能 | 新链路的做法 |
| --- | --- |
| 服务列表、实例（Pod）列表和状态 | agent 的状态上报里加上实例明细（Pod / 容器名、状态、重启次数、镜像）；`.cyclops/cyclops.yaml` 的 `services` 作为白名单 |
| 实例 describe | 新指令 `describe`（目标 + 实例名），按需请求 |
| 实例日志、服务日志 | 新指令 `logs`（目标 + 服务或实例名 + 行数 / 是否持续跟随），agent 分块回传；持续跟随的请求由 cyclops 定期续期，页面关闭后 agent 自动停止 |
| 服务重启 / 停止、CronJob 启用 / 停用 | 新指令 `restart`、`scale`、`suspend`；compose 对应 `restart` / `stop` |
| 变量覆盖 | 界面按 `cyclops.yaml` 的 `variables` 渲染表单，覆盖值存在「应用 × 环境 × profile」上，部署时合并到 values / env |
| 部署失败时的处理 | 取消进行中的部署；指令未送达时自动重发或立刻失败（MVP 里会锁 15 分钟） |
| 回滚 | 「部署到指定版本」已有；补一个「回滚到上一个成功版本」按钮 |
| webhook 触发部署 | 用 CLI + 按应用 token 取代，不再保留 `/api/hooks/*` |
| 操作日志 | 部署记录列表（已有数据，补页面） |
| 配置审计 | M2 的审计日志 |

导航上把新的「部署」和旧的「应用」合成一个入口：一个应用在新链路上有部署后，「应用」菜单下显示新页面。

**决策点**（第 1 项已定，其余需要在本阶段开始前定）：

1. **日志怎么取**：**已定（2026-11-25）——先做 agent 的 `logs` 指令**（实时 tail，经 MQTT 分块回传），不依赖观测通道，功能上先对齐。观测数据通道（gateway + Alloy，日志进中心 Loki）另开计划；它做好之后，历史日志查询走 Loki，`logs` 指令保留给实时查看。
2. **Secret 怎么管**（ADR-0002 待定项）。旧链路靠 vault 变量。建议：变量可以标记为 secret，值加密存在 cyclops，部署时由 agent 写成 K8s Secret / 主机上的文件，不进 values 和日志。
3. **compose 应用的制品**。MVP 里 compose 内容存数据库随指令下发。是否改成 OCI 制品（和 helm 一致），还是保持现状。建议保持现状，等有需要再改。

**验收**：`docs/specs/current/application/acceptance-scenarios/` 里的场景在新链路上逐条通过；agent 新指令都有单元测试和 e2e。

## M4：试点——cyclops 自己的 CI 部署

cyclops 的 CI 现在用旧链路给每个 PR 部署预览环境（应用 id `cyclops-<deploy>`）。把它换成新链路，用自己验证整条路径。

- 根目录 `.cyclops/` 补全：`envs/` 支持 PR 预览用的动态 profile（见下），values 覆盖 runner、mqtt-sub、mqtt-pub、playground 的镜像 tag（MVP 的 chart 只有 web）。
- **动态 profile**：PR 预览环境是按 PR 动态生成的（`cyclops-<deploy>`），而 profile 文件是静态的。给 CLI 的 `deploy` 加 `--name <实例名>`，让同一个 profile 可以部署成多个实例（release / namespace = `<id>-<实例名>`）。
- `ci.yml` 的 Deploy stage 改为：`cyclops release --version <sha> --set ...image.tag=<指纹 tag>` → `cyclops deploy --app cyclops --env <stage 环境> --profile preview --name <deploy>`；`pr-clean.yml` 改为 `cyclops deploy --uninstall`。
- 新旧并行跑两周：同一个 PR 两条链路各部署一份（不同 namespace），对比成功率和耗时。

**验收**：连续两周 PR 预览部署在新链路上成功率不低于旧链路；CI 里部署一步的耗时有前后对比数据。**下线条件**：之后删掉 CI 里旧的 Deploy stage 和 `cyclops-app-settings.json`。

## M5：逐个迁移应用

按 M0 定的顺序，每个应用走同一份清单：

1. 在应用仓库加 `.cyclops/`：chart 从 cluster 仓库搬到应用仓库（或继续引用 Harbor 上的外部 chart）；`extraVars` 逐项对应到 `values.yaml` / `variables`；每个部署环境一个 `envs/<profile>.yaml`，**显式写上现有的 `release` 和 `namespace`**。
2. 对比渲染结果：旧 playbook 用的 values 和新链路合并出来的 values 做 diff（`helm template` 两边的输出一致，或差异有解释）。
3. stage 环境：新链路部署一次，接管已有 release；验证服务、日志、变量覆盖。
4. 应用仓库的 CI 从 webhook 改为 CLI。
5. prod 环境：同上，选低峰期。
6. 观察一周没有回退到旧链路后，删除旧的 `Application` 记录和 webhook。

另外两台 docker 主机上的应用是新增的，直接用 compose 类型上新链路，不经过旧链路。

**验收**：线上 `Application` 表为空；最近两周 `Task` 表里没有新的 `ansible-playbook-apply` 任务。

## M6：下线旧链路

每一项都有下线条件，满足后单独提交，方便回退。

| 删除 | 下线条件 |
| --- | --- |
| `services/cyclops/application` 的 playbook 部署（`deploy.ts`、`variables.ts`、`seed.ts`、`task-logs.ts`）、`application-hook/`、`/api/hooks/*`、`/api/settings/applications/*`、旧「应用」「应用设置」页面 | M5 验收通过 |
| `apps/runner` 的 `ansible-playbook-apply`、`TaskType.ANSIBLE_PLAYBOOK_APPLY`、`RUNNER_ANSIBLE_VAULT_PASSWORD_FILE`、`KUBERNETES_KUBECONFIG_PATH` | 同上 |
| `apps/sample-app-cluster`、cluster 镜像的构建和发版（`docker-bake.hcl`、release-please、CI） | 同上；同时把 [ADR-0001](../adr/0001-monorepo-structure.md) 第 6 条标为已被取代 |
| admin 直接访问 K8s 的应用相关代码（`@repo/kubernetes` 的 `application/`）、`infra/k8s/cyclops-deployer.yaml` | 新页面不再调用 |
| `Application`、`ApplicationHook` 表 | 数据已导出备份；分两步：先停写，下一个版本再删表 |
| 镜像推送改为直接调 registry HTTP API 复制（不经 runner 和 Docker daemon） | 新实现的 e2e 通过 |
| `apps/runner` 整体、`packages/queue`、Redis 和 Bull Board、`Task` / `TaskLog` 表、三套任务日志 SSE 接口 | 上一行完成，仓库里没有 `createTask` 的调用方 |
| `apps/aio` 里的 runner、Redis | 上一行完成。aio 本身的去留见决策点 |

文档同步：`docs/architecture/application/` 下的 `deploy.md`、`deploy-logs.md`、`web-hook.md`、`ci-runner-api.md` 改写为新链路的设计或归档；`docs/specs/current/application/` 更新；`overview.md` 的运行时架构图重画；术语表补「环境」「profile」「版本」「agent」。

**决策点**：`apps/aio` 的去留（ADR-0002 待定项）。cyclops 改为部署在集群后，是否还需要 docker 单机形态。建议在 M6 开始前定：保留的话瘦身为 web + postgres + emqx；不保留就一并删除。

**验收**：`just check` 通过；`git diff --shortstat <MVP 之前的提交> HEAD` 的净增行数为负（不含文档和锁文件）；runner、cluster 镜像不再出现在 CI 和发版里。

## 不在本计划内

- 观测数据通道（gateway + Alloy，指标和日志汇入中心 Prometheus / Loki）和监控页面多环境化：另开计划。它不阻塞下线旧部署链路，但阻塞「cyclops 和被管集群完全分离」。
- 最开始讨论的其他简化项：`services/cyclops` 拆域（M6 之后这个域会小很多，届时再拆）、配置来源统一、`next-*` 包的去留（`apps/playground` 已在 2026-12-07 删除）、两个 mqtt 小应用合并。

## 风险

| 风险 | 应对 |
| --- | --- |
| M3 功能对齐的工作量被低估，旧链路迟迟下不掉，两套长期并存 | M3 按上表逐项验收；对不值得保留的功能直接决定不做，而不是拖着 |
| 接管已有 release 时 values 有差异，导致线上变更 | M5 第 2 步的渲染 diff 是硬门槛；先 stage 后 prod |
| EMQX 成为所有部署的单点 | M1 的生产配置里 EMQX 至少 3 节点；broker 不可用时接口立刻报错（已实现） |
| 中心 cyclops 被攻破等于所有环境被攻破 | M2 的按环境 ACL、固定指令集、agent 权限收紧；chart 来源限制为 Harbor |
| agent 与 cyclops 版本不一致 | 协议带版本号（已实现）；M1 的 runbook 里写明升级顺序：先升 cyclops，再升 agent |

## 应用清单（M0 填写）

| 应用 | 环境（集群 / namespace） | 触发方式 | 特殊点（vault 变量、前置任务、外部 chart） | 迁移顺序 | 状态 |
| --- | --- | --- | --- | --- | --- |
| cyclops（PR 预览、UAT） | stage / `cyclops-<deploy>` | CI（CLI） | 镜像 tag 覆盖；动态 profile；chart 还缺 runner、mqtt 桥、playground（这几个后来都已从仓库删除，不用再加） | 1 | CI 已改，未在 CI 和 stage 上验证 |
| sample-app | 本机 / `sample-app-uat` | CLI、界面 | 无 | 2 | 新写的样例，已在本机验证 |
| （其余待 M0 盘点） | | | | | |

## 实施记录

### M3 功能对齐（已完成，本机验证）

- agent 的状态上报带实例明细（Pod / 容器）和 CronJob；新增指令 `logs`、`describe`、`restart`、`scale`、`suspend`。按名字操作前都会确认服务 / 实例属于该应用。
- 只读指令（状态、日志、describe）不排队，不会被同一目标上的部署或卸载挡住。
- 变量覆盖存在 `TargetConfig`（应用 × 环境 × profile），优先级：界面覆盖 > profile > 基础 values。只有 `cyclops.yaml` 里标了 `overridable` 的变量能改。
- 指令未送达：agent 收到会改变目标的指令后先回一行确认，30 秒没有确认就判为未送达并失败，不再锁 15 分钟。没有做「取消进行中的部署」：helm / compose 的执行本身是秒级的。
- 回滚：详情页的「回滚到 <版本>」= 部署上一个成功过的不同版本。
- 界面：`/deploy/apps/<应用>/<环境>/<profile>` 详情页（服务与实例、日志、详情、重启 / 停止 / 启动、CronJob 暂停 / 恢复、变量、操作记录）。
- **日志是每 3 秒重新取最近 300 行，不是长连接流式**：协议和 agent 支持 `followSeconds` 持续跟随，界面还没用上。
- 没做：把旧的「应用」导航和新的「部署」合并成一个入口。M6 删除旧页面后自然只剩一个。
- webhook 不再保留，由 CLI + token 取代（M2）。

### M2 安全（已完成，本机验证，`just e2e 4`）

- EMQX 的认证和授权委托给 cyclops 的 HTTP 接口，授权结果不缓存。每个环境一份 agent 凭证（用户名 `agent:<环境 id>`），只能订阅自己的 `cmd`、发布自己的 `presence / state / log / result`。
- 环境必须先登记才能连接，不再「上线即出现」。凭证可以重新签发和吊销。
- **和计划不同**：没有做「一次性注册 token 换长期凭证」这一步，登记时直接签发长期凭证（只显示一次）。少一次交换，helm 模式的 agent 也不需要持久化换来的凭证。
- **吊销的限制**：对新连接立即生效；已经连着的 agent 不会被主动踢下线（需要调 EMQX 的管理 API，没做），cyclops 侧会立刻停止向它下发指令。
- 部署 API 支持按应用签发的 token（只能发布、部署、操作这一个应用）；全局 `CI_RUNNER_API_TOKEN` 保留，用于登记环境、签发 token。
- agent 拒绝部署到受保护的 namespace（系统 namespace 和它自己所在的）。**没有收紧 RBAC**，helm agent 仍是 `cluster-admin`。
- 审计：部署、服务操作、变量、凭证、token 的变更写入 `ConfigAuditLog`。
- cyclops chart：自带的 EMQX 改为 HTTP 认证，新增可选的 ingress（web 和 MQTT over WebSocket）。**WSS / TLS 没有在本机验证**，本机验证的是明文 WebSocket。
- 顺带修复：MQTT 首次连接失败时发出的订阅会丢（自举出来的实例里 web 比 EMQX 的认证回调先启动时必现）。

### M1 接入 CI（已写完，**没有在 CI 上跑过**）

- `apps/agent`、`apps/cli` 加入 `docker-bake.hcl`、release-please 配置、`ci.yml` / `release.yml` 的镜像构建和指纹脚本（照 mqtt-producer 的接法）。本地 `docker buildx bake --print agent cli` 正常，两个镜像本地能构建和运行。
- 发版时把 agent 的 chart 和 cyclops 的 chart 推到 `oci://harbor.36node.com/cyclops/charts`（`release.yml` 的 Publish helm charts）。
- agent / CLI 镜像基于官方 `node:22-alpine`，helm / kubectl / docker CLI 从官方工具镜像复制；CI 需要能拉 Docker Hub。
- `just services-up` 现在也启动 EMQX 和 registry，`just local-up` 已删除，验收脚本和它用同一个 compose 项目。
- 新增 [agent 安装手册](../runbooks/agent.md)，README 加了本地验证的步骤。
- **没做**：`.env.example`（本会话没有权限读写，需要补 `MQTT_USERNAME`、`MQTT_PASSWORD`、`MQTT_AUTH_HOOK_TOKEN`、`CYCLOPS_DEPLOY_ENABLED`）；cyclops chart 的资源限制和 EMQX 多节点配置；推分支后的 release-please dry-run。

### M4 cyclops 自己的 CI（已写完，**没有在 CI 上跑过**）

- `ci.yml` 的部署步骤改为用 CLI 镜像执行 `cyclops release` + `cyclops deploy`，`pr-clean.yml` 改为调部署 API 卸载。旧的 upsert 应用配置 + webhook 步骤和 `cyclops-app-settings.json` 已删除。
- PR 预览的动态命名：`cyclops release --alias pr-<编号>=preview` 把 `envs/preview.yaml` 复制成每个 PR 自己的 profile（已有同名 profile 文件时不覆盖，如 main 分支的 `uat`）。没有改数据模型。
- 需要先配置：仓库变量 `CYCLOPS_DEPLOY_ENV`（目标环境 id）、secret `CYCLOPS_DEPLOY_TOKEN`（应用 `cyclops` 的 token）。**没配时部署步骤会跳过并给出警告，也就是说合并后在配好之前 PR 预览和 UAT 不会自动部署。**
- **和计划不同**：没有「新旧并行两周」。旧链路在同一个分支里删掉了，无法并行对比。
- cyclops 的 chart 目前只部署 web、postgres、redis、emqx。旧 playbook 还部署 runner、mqtt-subscriber、mqtt-producer、playground，这些没有加进 chart；它们后来都已从仓库删除（playground 在 2026-12-07），不用再加。stage 上旧的 `cyclops-uat` 命名空间里还跑着旧 playbook 部署的 playground，用的是已有镜像。

### M5 迁移应用（只做了本仓库里的）

- `cyclops` 自己：根目录 `.cyclops/`（profile `uat`、`preview`），本机用它部署出了 `cyclops-uat`。
- 样例应用：`apps/sample-app`（helm）、`apps/sample-app-compose`（compose）是新写的，不是从旧样例迁移的。
- **线上的真实应用一个都没有迁。**

### M0 盘点（没有做）

- 线上的 `Application` 表和各应用的 playbook 我这里看不到。`docs/runbooks/ci.md` 里提到 cyclops 自己的部署 playbook 在 [36node/cluster](https://github.com/36node/cluster) 仓库（镜像 `harbor.36node.com/36node/cluster`，inventory `stage-cluster`），真实应用的 playbook 应该也在那里。
- 下面「应用清单」里除了前两行都还是空的。

### M6 下线旧链路（部分完成）

已删除（单独一个提交 `refactor!: remove the runner playbook deploy chain`）：

- admin 的旧「应用」「应用设置」页面，`/api/hooks/*`、`/api/settings/applications/*`、`/api/applications/*`。
- `services/cyclops/application`、`application-hook`；`packages/kubernetes` 的 application client；runner 的 `ansible-playbook-apply`。
- `apps/sample-app-cluster` 和 cluster 镜像（bake、release-please、指纹、workflow）；`infra/k8s` 的 deployer RBAC。
- aio 里的应用种子和 Ansible 配置。
- 顺带完成了最初讨论的一项简化：`services/cyclops` 不再转出整个 `@repo/db` 和 `@repo/queue`，runner 改用 `@repo/services/task`。

**没有做的：**

- **runner、`packages/queue`、Redis、`Task` / `TaskLog` 表、任务日志接口都还在**：镜像推送还依赖 runner 和 Docker。要去掉它们得先把镜像推送改成直接调 registry API，这次没有做。
- `Application`、`ApplicationHook` 两张表已从 schema 删除（2026-12-06）。`prisma db push` 遇到非空的表会停下来要求确认，所以 stage 上旧 `cyclops`、`cyclops-uat` 的库不能用新的 db 镜像原地升级；旧库里的 `Application` 表是盘点线上应用的来源，迁完之前不要动。
- `docs/runbooks/ci.md`、`aio.md`、`release.md` 里关于旧链路的内容已清理并按现在的代码改写（2026-12-05）。`docs/runbooks/installation.md` 已按现在的 chart 重写成安装总览（2026-12-05）；`docs/architecture/application/`、`docs/specs/current/application/` 已删除（2026-12-05）。
- `apps/playground` 已整个删除（2026-12-07）：里面全是旧界面的 mock，现在的 chart 也不部署它。CI、`docker-bake.hcl`、镜像指纹脚本不再构建 `playground` 镜像。
- aio 的去留没有定：现在的 aio 关闭了应用部署功能（它没有 broker 和 agent）。
- `.env.example` 没有更新（本会话没有权限读写）：要删旧变量（`RUNNER_ANSIBLE_VAULT_PASSWORD_FILE` 等），加 `MQTT_USERNAME`、`MQTT_PASSWORD`、`MQTT_AUTH_HOOK_TOKEN`、`CYCLOPS_DEPLOY_ENABLED`。
- `infra/docker/emqx/bootstrap-users.csv` 已删除（2026-12-06）。
- 根目录 README、`AGENTS.md`、架构总览里残留的「队列」说法已去掉（2026-12-06）；README 没有通读改写。

代码量（不含文档和锁文件，相对开始做 agent 之前的提交）：新增 9782 行，删除 13501 行，净减 3719 行。

### 合并和启用之前必须先确认的事

- **现有的 UAT 和新链路的目标重名（2026-11-26 确认）。** 现在由 playbook 部署的 UAT，release 和 namespace 就是 `cyclops-uat`；main 分支的部署名是 `uat`，新链路的目标也是它。新 chart（`infra/helm/cyclops`）用本地账号登录、自带 Postgres，直接覆盖会把登录方式和数据都换掉。为此加了两道保护：
  - CI：main 的 UAT 部署要仓库变量 `CYCLOPS_DEPLOY_UAT=true` 才执行，否则跳过。PR 预览只看 `CYCLOPS_DEPLOY_ENV`。
  - agent：同名 release 已经存在、但不是 cyclops 部署的（没有 `cyclops.36node.com/managed=true` 标签），部署和卸载都拒绝执行（`just e2e 4` 覆盖）。旧链路给还开着的 PR 部署的 `cyclops-pr-<编号>` 也受这条保护。
  - 这条保护只认 helm release。如果旧链路不是用 helm 装的（直接 apply 清单），同一个 namespace 里资源不重名的部分会并存，重名的部分 helm 会因为归属不对而失败。切换前要先看一眼。
- **切换 UAT**（要有人在场做，会丢旧 UAT 的数据，除非先迁数据）：
  0. CI 调用的 cyclops（secret `CYCLOPS_BASE_URL`）现在就是这个 UAT（2026-11-26 确认），它跑的是旧代码，没有 `/api/deploy/*`。所以在切换之前，设置 `CYCLOPS_DEPLOY_ENV` 只会让 PR 预览失败；CI 也没法让 UAT 把自己换掉。**决定（2026-11-26）：单独装一个控制端 cyclops。** 在管理集群用 `infra/helm/cyclops` 手动安装，`CYCLOPS_BASE_URL` 指过去，UAT 和 PR 预览都只是它的部署目标；控制端由人用 helm 升级，不经自己部署自己。步骤见[控制端安装手册](../runbooks/control-plane.md)，本机 OrbStack 上按手册装过一遍（web 就绪、连上自带的 EMQX、登记环境和签发应用 token 可用）；ingress 和证书只验证了能渲染，没有经真实入口访问过。没有选「UAT 自己管自己」：每次部署 UAT 都会重启正在下发指令的 web 和 EMQX。
  1. 在 UAT 所在集群装好 agent，在控制端 cyclops 里登记环境。
  2. `helm list -n cyclops-uat`、`kubectl get all,ingress,pvc -n cyclops-uat` 确认旧 UAT 是怎么装的；需要保留的数据先导出。
  3. 把 `.cyclops/envs/uat.yaml` 补齐到和旧 UAT 对等（登录方式、ingress、外部数据库或数据导入）。
  4. 卸载旧 UAT。想先并行跑一段时间的话，手动执行 `cyclops deploy --profile <别的名字>`（CI 里 main 的部署名固定是 `uat`，做不了并行）。
  5. 把仓库变量 `CYCLOPS_DEPLOY_UAT` 设为 `true`，重跑 main 的 CI。
- **CI 的部署步骤没有在真实 runner 上验证过**：它用 `docker run -v "$PWD:/work"` 跑 CLI 镜像，在 ARC 的 runner 上工作目录能不能挂进容器需要实际跑一次确认。
- PR 预览的地址现在由 `--set ingress.webHost=cyclops-<部署名>.36node.com` 设置，通知里只保留 Admin 的链接（DB 和 Playground 的链接已去掉，chart 不部署它们）。ingress 的 class 和证书没有配置，要按集群情况补到 `.cyclops/envs/preview.yaml`。
- 合并时 release-please 会按提交记录发版：有多个 `feat`，还有一个带 `BREAKING CHANGE` 的 `refactor!`，它改动到的组件（admin、runner、aio 等）会升主版本号。

### 这次复核出的已知限制

- **应用 token 管的是 cyclops 里的记录，不是集群里的权限。** 它只能发布和部署自己的应用，也不能把目标指到别的应用上；但 chart 的内容不受限，而 helm agent 是 `cluster-admin`，能发布应用的人事实上能在那个集群里做任何事。
- **EMQX 的授权不缓存**，agent 每发一条消息 EMQX 都回调一次 cyclops。界面每 3 秒取 300 行日志时，每个查看的人会带来约 300 次回调。量大了要开缓存或改成流式日志。
- cyclops 重启或不可用时，agent 连不上 broker、上报也会被拒绝（认证和授权都依赖它）。

