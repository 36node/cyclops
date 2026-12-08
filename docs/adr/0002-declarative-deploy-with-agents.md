# ADR-0002：应用声明式部署与环境 agent

- 状态：已采纳（2026-11）。实施情况和与本文的差异见 [MVP 计划](../plans/2026-11-25-agent-deploy-mvp.md) 和 [迁移计划](../plans/2026-11-25-migrate-and-retire-runner.md)；现在的设计见 [应用部署](../architecture/deploy/overview.md)
- 被部分取代：[ADR-0003](./0003-k8s-only-action-trigger-secrets.md) 去掉了 docker / compose 目标，定下了触发方式和 Secret 管理（2026-12-02，尚未实施，代码目前仍按本文）
- 被部分取代：[ADR-0008](./0008-mqtt-jwt-and-topic-root.md) 把第 6 条里 EMQX 的认证和授权改成 JWT，topic 加了可配置的前缀（2026-12-08，尚未实施）
- 部分取代：[ADR-0001](./0001-monorepo-structure.md) 第 6 条（`apps/sample-app-cluster` 作为 runner 的部署目标）

## 背景

当前点一次「部署」的链路是：

```text
admin → BullMQ(Redis) → runner → docker login → docker pull cluster:<tag>
      → docker create / cp kubeconfig、vault → Ansible 冷启动 → kubernetes.core.helm → K8s
```

问题：

1. **慢**：每次部署都要拉 cluster 镜像、起容器、冷启动 Ansible，而 playbook 实际只做了一次 `helm upgrade --install`。
2. **耦合**：应用的 chart、values、inventory 都打在 cluster 镜像里，改一个应用的部署方式要给 cluster 镜像发版；基础设施和应用混在一起。
3. **重**：runner 需要 Docker 权限、kubeconfig 文件、vault 密码文件、Harbor 凭证；Redis/BullMQ 基本只为这条链路存在。
4. **单一目标**：只能部署到 K8s，且目标集群由 inventory 隐式决定。另外两台机器计划用 docker 部署，现有模型容纳不了。

目标：其他人只要把 cyclops 和各环境的 agent 装好，基础设施就就绪；之后每个应用在自己仓库里声明如何部署，通过 cyclops 操作。

## 决策

1. **三层切分**
   - 平台层（cluster 仓库）：K8s / docker 主机、ingress、监控，以及安装 cyclops 和 agent。不再包含任何具体应用。
   - 控制面（cyclops）：中心化，部署在管理集群里，管理多个环境。
   - 应用层：每个应用仓库的 `.cyclops/` 目录声明部署方式。

2. **`.cyclops/` 声明部署**。`type` 目前只有 `helm`（K8s）和 `compose`（docker）两种，不会有第三种。草案：

   ```text
   .cyclops/
     cyclops.yaml        # type、id、name、services 白名单、可覆盖变量
     values.yaml         # helm：基础 values
     compose.yaml        # compose：服务定义
     envs/<env>.yaml     # 环境覆盖（namespace、副本数等）
   ```

   ```yaml
   # cyclops.yaml
   type: helm
   id: sample-app
   name: Sample App
   chart: ./chart        # 或 oci://harbor.36node.com/charts/sample-app
   services:
     - { name: sample-app, type: deployment }
   variables:
     cronjob.schedule: { default: "*/10 * * * *", overridable: true, input: cron }
   ```

   应用 CI 把 chart / compose 连同 `.cyclops/` 打成 OCI 制品推到 Harbor，再调 cyclops webhook 登记版本。前置步骤（迁移等）用 helm hook / compose 的一次性服务，在目标环境内执行。

3. **不用 Flux，由 agent 直接执行**。K8s 用 `helm upgrade --install`（不 `--wait`，就绪状态从 K8s 查询），docker 用 `docker compose up -d`。两种都秒级返回，没有长任务。

4. **agent 跟着环境走，`type` 只决定能不能跑**
   - 一个环境（一个 K8s 集群或一台 docker 主机）对应一个 agent，agent 以 `helm` 或 `compose` 模式运行，注册时上报能力（type、是否有 ceph 等）。
   - **环境与 profile 是两个概念**：环境是部署目标（集群 / 主机）；profile 是 `.cyclops/envs/<profile>.yaml` 里的一套配置覆盖（如 `uat`、`prod`）。同一个环境里可以同时部署多个 profile。
   - 部署的单位是「应用 × 版本 × 环境 × profile」；cyclops 校验目标环境的 agent 支持应用的 `type` 后下发。
   - 管理集群自身也注册为一个环境、装 agent，cyclops 不对本集群特殊处理。

5. **agent 只出站，只接受有限指令**
   - agent 主动连中心，环境不开入站端口。
   - 指令集固定：部署、卸载、回滚、状态快照、describe、日志、服务启停 / 扩缩容；参数用 Zod 校验，不提供任意命令执行。
   - 制品由 agent 用环境本地凭证从 Harbor 拉取，cyclops 只下发制品引用、版本和 values。
   - 注册：cyclops 里建环境生成一次性 token，安装 agent 时带上，注册后换成该 agent 专属、可吊销的凭证。

6. **控制通道走 MQTT over WSS（复用 EMQX）**

   ```text
   cyclops-web ──publish──▶ cyclops/env/<envId>/cmd ──▶ agent（只订阅自己环境）
   cyclops-web ◀─subscribe─ cyclops/env/<envId>/{presence,state/<target>,log/<reqId>,result/<reqId>} ◀── agent
   agent ──MQTT over WSS（443，出站）──▶ EMQX（管理集群）
   ```

   - **目标状态由 agent 主动上报**：agent 自己发现本环境里由 cyclops 部署的目标，状态变化时和定期把工作负载快照发布到 `state/<target>`（retained）；cyclops 存库，界面只读库，不为了展示向 agent 发请求。
   - **在线状态**：agent 连接时设遗嘱消息（LWT），掉线由 broker 发布离线；在线状态用 retained 消息保存在 `cyclops/env/<envId>/presence`。
   - **身份与权限**：EMQX 的认证和 ACL 委托给 cyclops 的 HTTP 接口，cyclops 是 agent 身份的唯一来源，吊销即时生效；ACL 限定 agent 只能读写 `cyclops/env/<自己>/#`。（已被 [ADR-0008](./0008-mqtt-jwt-and-topic-root.md) 取代：改用 cyclops 签发的 JWT）
   - **请求 / 响应**：用 MQTT 5 的 response topic + correlation data（或消息内 `requestId`），cyclops 侧设超时。
   - **幂等**：QoS 1 至少一次投递，agent 按 taskId / requestId 去重。
   - **不执行过期指令**：指令设 MQTT 5 消息过期时间，agent 收到后再校验时间戳，离线期间积压的部署不会在上线后补执行。
   - **大消息**：日志实时查看、describe 结果分块发布，单条消息不超过 EMQX 的报文上限（默认 1MB）。
   - EMQX 成为部署链路的关键依赖，管理集群内按高可用部署（至少 3 节点）。
   - cyclops-web 作为常驻 MQTT 客户端收发消息（自托管 Node 进程，不依赖 Next.js 的 WebSocket 支持）。

7. **观测数据经 agent 汇入管理集群的 Prometheus / Loki**
   - 每个环境装 [Grafana Alloy](https://grafana.com/docs/alloy/latest/)（随 agent 安装包一起分发：helm 子 chart / compose 服务），采集指标和日志，写给本地 agent。
   - 数据通道是 HTTP（remote_write、Loki push），**不走 MQTT**：两者原生带批量和重试，Alloy 直接支持。
   - agent 无状态流式转发到 `cyclops-gateway`；缓冲、重试由 Alloy 的 WAL 负责。
   - gateway 是管理集群里一个很薄的 HTTP 服务：校验 agent 凭证，按 agent 身份**强制改写** `cluster` 标签后写入 Prometheus / Loki，环境无法冒充其他环境。
   - 中心 Prometheus / Loki 不对外暴露。环境需要出站访问 EMQX（WSS）和 gateway 两个入口，可放在同一域名下按路径分流。
   - 另外两台机器的指标和日志发到管理集群已确认可以。
   - 已实现（2026-12-01），见 [观测数据通道](../architecture/deploy/observability.md)。

8. **多环境界面**：顶栏环境切换器（只有一个环境时隐藏），当前环境放进 URL；监控页按当前环境查询，所有 PromQL / LogQL 加 `cluster` 过滤；应用列表展示各环境的部署版本和状态，详情按环境分 tab；页面按环境能力显示或隐藏（docker 环境无节点 / Ceph 页，改为主机指标）。

## 目标形态

```text
管理集群（也是一个环境）
┌────────────────────────────────────────────────────────────────┐
│ cyclops-web (Next.js) ◀──MQTT──▶ EMQX              Postgres      │
│ cyclops-gateway ──▶ Prometheus / Loki                           │
└───────────────▲──────────────────────────▲─────────────────────┘
                │ 控制：MQTT over WSS      │ 数据：HTTP（remote_write / Loki push）
                │ （均由 agent 出站发起）   │
        ┌───────┴────────────────┬─────────┴──────────┐
┌───────┴────────┐  ┌────────────┴────┐  ┌────────────┴─────┐
│ k8s-uat        │  │ k8s-prod        │  │ dengbao-01 / 02  │
│ helm agent     │  │ helm agent      │  │ compose agent    │
│ + Alloy        │  │ + Alloy         │  │ + Alloy          │
└────────────────┘  └─────────────────┘  └──────────────────┘
```

## 否掉的方案

- **Flux（helm-controller + HelmRelease）**：持续调谐和漂移修复的价值在「git 为唯一事实来源」的 GitOps 场景更大；cyclops 是人工触发、事实来源在 cyclops。Flux 只覆盖 K8s，docker 仍要自己执行，会形成两套执行模型。它的回滚、revision 历史 helm 本身已有。以后若需要自动修复漂移，可只把 helm agent 的执行方式换成写 HelmRelease，接口不变。
- **自建 WebSocket 服务（cyclops-hub）做控制通道**：断线重连、心跳、在线状态、按环境的权限隔离都要自己实现；EMQX 已在运维，这些是协议和 broker 自带的。且 Next.js App Router 不支持原生 WebSocket 服务端，需额外起服务。
- **指标、日志也走 MQTT**：remote_write / Loki push 是 HTTP + protobuf，自带批量和重试，塞进 MQTT 需要自己做一遍转换。
- **每个环境部署一个 cyclops**：无法统一管理多集群和另外两台机器。
- **保留 runner + Ansible，只做镜像缓存优化**：解决不了应用与 cluster 镜像的耦合，也覆盖不了 docker 目标。
- **agent 把指标、日志直接送给 cyclops 存储**：cyclops 会被迫变成时序库和日志系统。
- **Alloy 直连中心 Prometheus / Loki**：中心要对外暴露并为每个环境配多套凭证；`cluster` 标签由采集端自填，可伪造。
- **agent 转发对环境本地 Prometheus / Loki 的查询**：docker 主机要各跑一套 Prometheus + Loki，负担重；跨环境总览难做。

## 后果

- 删除：`apps/runner`、cluster 镜像中的应用部署职责（`apps/sample-app-cluster` 改造为一个带 `.cyclops/` 的样例应用）、`ANSIBLE_PLAYBOOK_APPLY` 任务类型、kubeconfig / vault 文件配置。
- 新增：`apps/agent`（TS，`--mode helm|compose`，以 helm chart 和 compose 两种形式分发）、`apps/gateway`（观测数据网关）。
- `@repo/mqtt` 从「MQTT 桥专用」变为控制面核心依赖，需要补 MQTT 5（response topic、消息过期）支持；依赖规则上 services 将通过它与 agent 通信。
- 镜像推送若改为直接调用 registry HTTP API 复制，可同时去掉 Redis / BullMQ。
- 数据模型：新增 `Environment`、`Deployment`（应用 × 环境 × 版本 × values × 状态）；`Application` 的 `playbook` 字段由 `.cyclops/` 登记的元数据取代；Task 需关联环境和操作人。
- cyclops-web 不再直接访问 K8s API，状态、describe、服务控制都经 MQTT → agent。
- 所有监控查询需加 `cluster` 标签，[概览](../architecture/monitoring/glance/promql-mapping.md)、[节点](../architecture/monitoring/node/promql-mapping.md)、[存储](../architecture/monitoring/storage/promql-mapping.md) 的 PromQL 映射要同步修改。
- EMQX 需高可用部署；gateway 要按所有环境的总写入量规划资源，它是无状态的，可水平扩展。

## 待定

- 应用 Secret 的管理方式：cyclops 管理（变量标记为 secret，由 agent 写成 K8s Secret / 主机文件）还是接 external-secrets。
- `.cyclops/` 制品的打包格式细节，以及 `compose` 类型的回滚语义（cyclops 保留历史版本的 compose + 变量）。
- cyclops ↔ agent 消息协议（topic 结构、消息 schema）的版本协商与兼容策略。
- ~~`apps/aio` 的去留：cyclops 改为部署在集群后，是否还需要 docker 单机形态。~~ 已定：aio 镜像删除，不用 K8s 时按[文档](../runbooks/docker.md)用 docker compose 部署，见 [ADR-0007](./0007-release-artifacts.md)。
- 现有应用的迁移顺序与新旧链路并存期。
