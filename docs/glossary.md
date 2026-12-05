# 术语表

| 术语 | 含义 | 代码 / 文档 |
| --- | --- | --- |
| 应用 | 一个 helm chart 在一个集群的一个命名空间里的一次安装，在界面上创建（[ADR-0004](./adr/0004-app-is-a-chart-in-a-namespace.md)）。id 是 `app_` 加 6 位字符，名称可以重名，集群里的 release 名是 `<名称>-<id 后 6 位>`。另有旧的一种：用 `.cyclops/` 声明、由 `cyclops.yaml` 里的 `id` 标识，仍然可用 | `services/deploy/app.ts`；[应用部署](./architecture/deploy/overview.md) |
| 命名空间（应用管理里的） | 应用隔离和权限的单位：能用一个命名空间的账号，能看到并操作里面全部应用。每个账号在每个集群有一个个人命名空间 `u-<账号>`，平台运维可以建共享命名空间 | `services/deploy/namespace.ts` |
| chart 约束 | 界面上创建的应用，chart 只能有命名空间级的资源、不能写别的命名空间、资源名以 release 名开头；agent 部署前用 `helm template` 检查 | `apps/agent/src/executors/helm.ts` 的 `checkRendered` |
| 平台运维 / 普通用户 | 两种角色。平台运维（会话里有 `admin` 角色）多一组「集群监控」菜单，能管命名空间 | `apps/admin/lib/viewer.ts` |
| `.cyclops/` | 应用仓库里的部署声明目录：`cyclops.yaml`（类型、受管服务、可覆盖变量、需要的 Secret）、`values.yaml`、`envs/<profile>.yaml` | `packages/agent-protocol/manifest.ts` |
| 集群（Environment） | 一个接入 cyclops 的 K8s 集群，对应一个 agent 和一份凭证。以前叫「环境」，代码里的标识符、数据库表、API 路径和 MQTT topic 仍然用 environment / env（[ADR-0003](./adr/0003-k8s-only-action-trigger-secrets.md)） | `services/deploy/environment.ts`、`access.ts` |
| 管理集群 | cyclops 监控页面查询的那个 Prometheus 所在的集群。它的指标没有 `cluster` 标签，由 `CYCLOPS_LOCAL_CLUSTER_ID` 指明是哪个集群 | [监控页面按集群查询](./architecture/monitoring/multi-cluster.md) |
| agent | 跑在集群里的常驻进程，通过 MQTT 接收 cyclops 的指令并执行，主动上报状态 | `apps/agent/`；[runbook](./runbooks/agent.md) |
| 版本（Release） | 应用 `.cyclops/` 的一次发布，内容不可变 | `services/deploy/release.ts` |
| profile | `.cyclops/envs/<profile>.yaml`，一套配置覆盖（如 `uat`、`prod`）。和集群是两个概念：同一集群可以部署多个 profile | 同上 |
| 目标（target） | 集群里的一个部署实例：release + namespace。一个目标只属于一个应用 | `services/deploy/deployment.ts` |
| 部署（Deployment） | 一次部署或卸载：应用 × 版本 × 集群 × profile | 同上 |
| 变量覆盖 | 在界面上修改 `cyclops.yaml` 里标了 `overridable` 的变量，存在「应用 × 集群 × profile」上，下次部署生效 | `services/deploy/variables.ts` |
| Secret | 应用的敏感配置。变量名在 `cyclops.yaml` 的 `secrets` 里声明，值按「应用 × 集群 × profile」录入，用集群公钥加密后只保存在目标集群的 K8s Secret 里，cyclops 只记变量名 | `packages/agent-protocol/secret.ts`、`services/deploy/secrets.ts`；[应用部署](./architecture/deploy/overview.md#secret) |
| 集群公钥 / 指纹 | agent 生成的密钥对里的公钥，用来加密 Secret；指纹是它的 SHA-256，接入集群时人工核对 | `apps/agent/src/keypair.ts`；[runbook](./runbooks/agent.md) |
| 应用 token | 给应用仓库 CI 用的部署 API token，只能发布这一个应用，并部署到签发时指定的集群。全局 token 是 `CI_RUNNER_API_TOKEN` | `services/deploy/access.ts` |
| Runner | BullMQ worker，目前只执行镜像推送任务。应用部署不经过它 | `apps/runner/` |
| 配置审计（ConfigAudit） | 变更记录：部署、服务操作、变量、Secret（只记变量名）、集群凭证、应用 token，带操作人 | `services/deploy/audit.ts`、`services/cyclops/config-audit/` |
| Glance / 监控概览 | `/monitoring/glance` 概览页的七张卡片（告警、容量、CPU、内存、容器、节点、存储） | [概览 PromQL](./architecture/monitoring/glance/promql-mapping.md) |
| Test Harness | 测试辅助开关（`TEST_HARNESS_ENABLED`），让 QA 不改 Prometheus 数据就往节点 / 存储列表里注入虚拟数据 | [节点 Test Harness](./architecture/monitoring/node/test-harness.md) |
| 消息流（Message Stream） | 配置文件里声明的 MQTT 订阅模式；mqtt-subscriber 把消息写入 Loki，admin 从 Loki 查询展示 | [消息流](./architecture/tools/message-stream.md) |
| 容器仓库项目 | Harbor 中允许 cyclops 查看和操作的项目，由 `container-registry.config.json` 配置 | [Harbor 仓库](./architecture/resources/container/harbor-projects.md) |
| Stargate | 36node 的认证服务，admin 默认用它登录（`CYCLOPS_AUTH_MODE=stargate`），也可以用本地账号（`local`） | `apps/admin/stargate.ts`、`services/auth/` |
| AIO | admin + runner + Postgres + Redis 打进一个镜像的一体化部署形态 | [AIO](./runbooks/aio.md) |
| 镜像指纹 | CI 根据镜像输入文件计算的哈希，输入没变就复用已有镜像，不重新构建 | `tools/ci/docker-image-fingerprint.sh`、[CI](./runbooks/ci.md) |
