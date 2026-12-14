# Cyclops 文档

| 目录 | 内容 | 什么时候读 |
| --- | --- | --- |
| [architecture/](./architecture/overview.md) | 系统全景、目录与依赖方向、各模块设计（数据源、PromQL 映射、API） | 改某个模块之前 |
| [specs/](./specs/index.md) | 产品规格：`current/` 描述当前行为与验收标准，`YYYYMM-NN-slug/spec.md` 是单个功能的规格 | 做功能、判断“应该是什么行为”时 |
| [adr/](./adr/) | 架构决策记录：为什么这么做、否掉了什么 | 想调整结构或推翻既有做法之前 |
| [plans/](./plans/) | 进行中的实施计划；完成的放进 `plans/archive/` | 接手进行中的工作时 |
| [runbooks/](./runbooks/) | 部署（helm、docker compose）、CI、发版 | 部署和运维时 |
| [glossary.md](./glossary.md) | 领域术语 | 碰到不确定的名词时 |

## 常用入口

- 安装总览（组件、依赖、环境变量）：[runbooks/installation.md](./runbooks/installation.md)
- 用 Docker 部署控制端（docker compose）：[runbooks/docker.md](./runbooks/docker.md)
- 安装控制端 cyclops：[runbooks/control-plane.md](./runbooks/control-plane.md)
- Stargate 0.3.0 接入与本地认证：[runbooks/stargate.md](./runbooks/stargate.md)
- UAT 与示例集群：[runbooks/uat.md](./runbooks/uat.md)
- 数据库迁移与 baseline：[runbooks/database-migrations.md](./runbooks/database-migrations.md)
- 安装和管理 agent：[runbooks/agent.md](./runbooks/agent.md)
- 给应用接入 cyclops（`.cyclops/`、Secret、GitHub Action）：[runbooks/onboard-app.md](./runbooks/onboard-app.md)
- 生产部署声明迁移与旧格式清理：[迁移与收尾清单](./plans/archive/2026-12-13-deploy-target-migration-cleanup.md)
- CI 流程与镜像构建：[runbooks/ci.md](./runbooks/ci.md)
- 统一版本决策：[ADR-0009](./adr/0009-unified-release-version.md)
- 发版（release-please）：[runbooks/release.md](./runbooks/release.md)
- 监控页面按集群查询：[architecture/monitoring/multi-cluster.md](./architecture/monitoring/multi-cluster.md)
- 应用部署设计：[architecture/deploy/overview.md](./architecture/deploy/overview.md)（旧链路 runner + Ansible playbook 的文档 `architecture/application/`、`specs/current/application/` 已于 2026-12-05 删除，需要时看 git 历史）
- 部署简化决策：[ADR-0014](./adr/0014-app-secrets-registry-credentials-and-deletion.md)（独立仓库凭证、应用 Secrets、完整删除应用、取消命名空间模式；已采纳，待实施）
- 结构决策：[adr/0001-monorepo-structure.md](./adr/0001-monorepo-structure.md)
- 部署架构决策：[adr/0002-declarative-deploy-with-agents.md](./adr/0002-declarative-deploy-with-agents.md)，后续调整见 [adr/0003-k8s-only-action-trigger-secrets.md](./adr/0003-k8s-only-action-trigger-secrets.md)、[adr/0004-app-is-a-chart-in-a-namespace.md](./adr/0004-app-is-a-chart-in-a-namespace.md)；不内置镜像仓库见 [adr/0005-no-built-in-registry.md](./adr/0005-no-built-in-registry.md)；CI 用个人令牌按名称创建和部署应用见 [adr/0006-ci-applies-apps-by-name.md](./adr/0006-ci-applies-apps-by-name.md)；发布产物（Docker Hub 上的 3 个镜像和 chart、npm 上的 CLI）见 [adr/0007-release-artifacts.md](./adr/0007-release-artifacts.md)，控制端和 agent 合成一个 chart 见 [adr/0012-one-chart-with-switches.md](./adr/0012-one-chart-with-switches.md)；MQTT 改用 JWT 认证、topic 加前缀见 [adr/0008-mqtt-jwt-and-topic-root.md](./adr/0008-mqtt-jwt-and-topic-root.md)；按模式登记命名空间、每个 PR 一个命名空间见 [adr/0011-namespace-patterns.md](./adr/0011-namespace-patterns.md)；命名空间不分类型、管理员能用全部命名空间见 [adr/0013-namespaces-without-kinds.md](./adr/0013-namespaces-without-kinds.md)

## 写文档的约定

- 功能先写 spec（`specs/<YYYYMM-NN-slug>/spec.md`），再写 plan（`plans/`），审过再实现；plan 完成后挪到 `plans/archive/`。
- spec 里引用设计稿时写带 `node-id` 的 Figma frame 链接，不写“见设计稿”。
- 文档间用相对链接；`just check` 会跑 `tools/docs/check-links.ts` 检查链接是否有效。
- Notion、飞书里做出的决策要沉淀成 `adr/` 下的一篇记录。
