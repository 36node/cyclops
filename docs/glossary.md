# 术语表

| 术语 | 含义 | 代码 / 文档 |
| --- | --- | --- |
| 应用 | 一个 Helm chart 在一个集群的一个命名空间里的一次安装，由界面、CLI 或 GitHub Action 创建。名称在命名空间内唯一，release 名在创建后固定 | `services/deploy/app.ts`、[应用部署](./architecture/deploy/overview.md) |
| 命名空间（应用管理里的） | 应用隔离和权限的单位：能用一个命名空间的账号，能看到并操作里面全部应用。不分类型，都可以加多个账号，管理员能用全部。每个账号在每个集群有一个默认的 `u-<账号>`；其余的由管理员建，或管理员第一次部署到那里时自动登记（[ADR-0013](./adr/0013-namespaces-without-kinds.md)） | `services/deploy/namespace.ts` |
| 命名空间模式 / 派生的命名空间 / 模板 | 管理员登记的「前缀*」（如 `my-app-pr-*`）。账号第一次在匹配的命名空间里创建应用时，这个命名空间自动登记为派生的命名空间，权限跟着模式走；模式上录的共享 Secrets 和仓库凭证是模板，部署前由 agent 写进派生的命名空间（[ADR-0011](./adr/0011-namespace-patterns.md)） | `services/deploy/namespace.ts`、`apps/agent/src/executors/namespace-secrets.ts` |
| chart 约束 | 界面上创建的应用，chart 只能有目标命名空间内的资源，资源名称由 chart 决定；agent 部署前用 `helm template` 检查 | `apps/agent/src/executors/helm.ts` 的 `checkRendered` |
| 管理员 / 普通用户 | 两种角色。管理员（会话里有 `admin` 角色）多一组「集群监控」菜单，能管命名空间 | `apps/admin/lib/viewer.ts` |
| `.cyclops/` | GitHub Action 按目标读取 `.cyclops/<target>/env.yaml` 和同目录的 `values.yaml` | `tools/deploy-action/read-target.mjs` |
| 集群（Environment） | 一个接入 cyclops 的 K8s 集群，对应一个 agent 和一份凭证。以前叫「环境」，代码里的标识符、数据库表、API 路径和 MQTT topic 仍然用 environment / env（[ADR-0003](./adr/0003-k8s-only-action-trigger-secrets.md)） | `services/deploy/environment.ts`、`access.ts` |
| 管理集群 | cyclops 监控页面查询的那个 Prometheus 所在的集群。它的指标没有 `cluster` 标签，由 `CYCLOPS_LOCAL_CLUSTER_ID` 指明是哪个集群 | [监控页面按集群查询](./architecture/monitoring/multi-cluster.md) |
| agent | 跑在集群里的常驻进程，通过 MQTT 接收 cyclops 的指令并执行，主动上报状态 | `apps/agent/`；[runbook](./runbooks/agent.md) |
| 版本（Release） | 每次部署保存的 chart、values 和部署来源快照 | `services/deploy/app.ts` |
| profile | 旧部署记录中的配置标识。新 Action 使用 `.cyclops/<target>/` 声明集群、命名空间和应用名 | 同上 |
| 目标（target） | 集群里的一个部署实例：release + namespace。一个目标只属于一个应用 | `services/deploy/deployment.ts` |
| 部署（Deployment） | 一次部署或卸载：应用 × 版本 × 集群 × profile | 同上 |
| Secret | 应用的敏感配置。客户端按应用登记的目标用集群公钥加密，值只存在目标集群，Cyclops 只记变量名和修改信息 | `packages/agent-protocol/secret.ts`、`services/deploy/secrets.ts`、[应用部署](./architecture/deploy/overview.md#secret) |
| 集群公钥 / 指纹 | agent 生成的密钥对里的公钥，用来加密 Secret；指纹是它的 SHA-256，接入集群时人工核对 | `apps/agent/src/keypair.ts`；[runbook](./runbooks/agent.md) |
| 应用 token（旧） | 旧版按应用签发的部署令牌，已下线。CI 使用个人访问令牌，按账号和命名空间授权 | [应用管理](./specs/current/apps/)、`services/deploy/user-token.ts` |
| 配置审计（ConfigAudit） | 变更记录：部署、服务操作、变量、Secret（只记变量名）、集群凭证、应用 token，带操作人 | `services/deploy/audit.ts`、`services/cyclops/config-audit/` |
| Glance / 监控概览 | `/monitoring/glance` 概览页的七张卡片（告警、容量、CPU、内存、容器、节点、存储） | [概览 PromQL](./architecture/monitoring/glance/promql-mapping.md) |
| Test Harness | 测试辅助开关（`TEST_HARNESS_ENABLED`），让 QA 不改 Prometheus 数据就往节点 / 存储列表里注入虚拟数据 | [节点 Test Harness](./architecture/monitoring/node/test-harness.md) |
| Stargate | 36node 的身份认证服务（接入 0.3.0，权限由 Cyclops 管理），admin 默认用它登录（`CYCLOPS_AUTH_MODE=stargate`），也可以用本地账号（`local`） | `apps/admin/stargate.ts`、`services/auth/` |
| 构建版本 | CI 每次构建给 chart 和镜像打的同一个版本号 `x.y.z-sha-<提交短 SHA>`，只推内部 Harbor，给 PR 预览和 UAT 用 | [CI](./runbooks/ci.md) |
