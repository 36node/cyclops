# 架构总览

Cyclops 是运维管理平台：为 Prometheus、Alertmanager、Harbor、Kubernetes、Ansible 等基础设施提供一站式管理界面，并通过 runner 执行应用部署。仓库是 pnpm + Turborepo monorepo，结构遵循《AI-native Monorepo 结构规范》，偏离规范的地方见 [ADR-0001](../adr/0001-monorepo-structure.md)。

## 目录

```text
.
├── apps/                    # 可部署单元
│   ├── admin/               # 管理后台（Next.js 16 App Router，端口 3000）
│   ├── runner/              # 异步任务执行器（BullMQ worker），执行部署 playbook
│   ├── aio/                 # admin + runner + Postgres + Redis 一体化镜像
│   ├── mqtt-subscriber/     # MQTT 订阅器，把消息写入 Loki
│   ├── mqtt-producer/       # MQTT 生产者，按固定间隔发布心跳消息
│   ├── agent/               # 环境 agent：在目标集群 / docker 主机里执行 cyclops 下发的部署指令（ADR-0002）
│   ├── cli/                 # cyclops CLI：把应用仓库的 .cyclops/ 发布到 cyclops 并部署
│   ├── sample-app/          # 用 .cyclops/ 声明部署的样例应用（helm）；sample-app-compose 是 compose 版本
│   ├── playground/          # UI 试验场（mock 数据）
│   └── sample-app-cluster/  # runner 的部署目标样例（Python + Ansible + Helm，cluster 镜像）
├── services/                # @repo/services：业务层，不发布、不单独部署
├── packages/                # 内部共享包，互不嵌套
│   ├── config/              # @repo/config：环境变量（t3 env + Zod）
│   ├── db/                  # @repo/db：Prisma schema 与 client（单独出 db 镜像）
│   ├── redis/               # @repo/redis：共享 ioredis 客户端
│   ├── queue/               # @repo/queue：BullMQ 队列封装
│   ├── prometheus/ loki/ kubernetes/ ceph/ mqtt/   # 外部系统 client
│   ├── lib/                 # 通用工具函数
│   ├── ui/                  # 组件库（shadcn/ui + Storybook）
│   └── next-config/ next-form/ next-stargate/ next-table/ typescript-config/
├── infra/                   # docker compose（本地依赖、aio）、k8s RBAC
├── tools/                   # 仓库脚本：dev、ci、codegen、docs、guild
└── docs/                    # 架构、ADR、规格、实施计划、运维手册
```

## 依赖方向

```text
apps/*  ──>  @repo/services  ──>  @repo/{db, redis, queue, prometheus, loki, kubernetes, ceph, mqtt}  ──>  @repo/config
  │                                       kubernetes、ceph ──> prometheus
  └──>  @repo/config、lib、ui、next-*
```

- `packages/` 下的包不依赖 `services/` 和 `apps/`。
- apps 不直接使用数据层和外部系统 client，例外是 MQTT 桥：mqtt-producer 用 `@repo/mqtt`，mqtt-subscriber 用 `@repo/mqtt`、`@repo/loki`。
- services 的业务域之间只通过对方的 `index.ts` 调用。
- 这些规则由 `pnpm lint:deps`（dependency-cruiser）检查，违规基线 `.dependency-cruiser-known-violations.json` 已清空，现在没有已知违规。

## 运行时

```text
┌──────────────┐  ┌──────────────┐  ┌──────────────────┐  ┌──────────────────┐
│  apps/admin  │  │ apps/runner  │  │     apps/mqtt-   │  │     apps/mqtt-   │
│  Next.js 16  │  │  MQ worker   │  │     subscriber   │  │     producer     │
└──────┬───────┘  └──────┬───────┘  └────────┬─────────┘  └────────┬─────────┘
       │                 │                   │                     │
       ▼                 ▼                   ▼                     ▼
┌─────────────────────────────────┐  ┌───────────────┐     ┌───────────────────┐
│            services/            │  │ packages/loki │     │   packages/mqtt   │
│  auth、cyclops、task、container   │  │   Loki Push   │     │   MQTT Broker     │
└──┬──────────┬──────────┬────────┘  └──────┬────────┘     └───────────────────┘
   │          │          │                  │
   ▼          ▼          ▼                  ▼
┌────────┐ ┌────────┐ ┌───────────────┐ ┌──────────────┐
│   db   │ │ queue  │ │ prometheus、   │ │     Loki     │
│ Prisma │ │ BullMQ │ │ kubernetes、   │ └──────────────┘
└───┬────┘ └───┬────┘ │ ceph、loki     │
    ▼          ▼      └───────────────┘
┌────────┐ ┌────────┐
│Postgres│ │ Redis  │
└────────┘ └────────┘
```

- admin 和 runner 通过 `@repo/services` 复用认证、数据库、队列和外部系统访问。
- admin 写入部署任务，runner 通过 `@repo/services/cyclops` 创建 worker，消费 Redis 中的 BullMQ 任务，在 cluster 镜像里执行 Ansible playbook。
- mqtt-subscriber 订阅 MQTT topic，把消息通过 `@repo/loki` 写入 Loki；admin 的消息流页面从 Loki 查询。
- 没有独立的内部 API 服务，业务层在工作区内直接复用。
- 新的声明式部署链路（[ADR-0002](../adr/0002-declarative-deploy-with-agents.md)，与上面的 runner 链路并存，由 `CYCLOPS_DEPLOY_ENABLED=true` 开启）：应用仓库的 `.cyclops/` 经 `apps/cli` 发布成版本；admin 通过 `@repo/services/deploy` 把部署指令经 MQTT（EMQX）下发给目标环境里的 `apps/agent`，agent 执行 `helm upgrade --install` 或 `docker compose up -d` 并回传结果。协议在 `packages/agent-protocol`。

## 技术栈

- **框架**：Next.js 16（App Router）、React 19
- **包管理与构建**：pnpm 10、Turborepo、tsup、just、mise
- **UI**：Tailwind CSS 4、shadcn/ui、Radix UI、Storybook
- **数据库**：Postgres、Prisma 7
- **任务队列**：Redis 7、BullMQ、Bull Board
- **质量工具**：TypeScript、Biome（Ultracite）、Vitest、dependency-cruiser

## 各模块设计

- 应用：[部署](./application/deploy.md)、[操作日志](./application/deploy-logs.md)、[Web Hook](./application/web-hook.md)、[CI Runner API](./application/ci-runner-api.md)、[实例详情数据源](./application/instance/data-sources.md)、[单服务控制](./application/status/service-control.md)
- 监控：[概览 PromQL](./monitoring/glance/promql-mapping.md)、[节点 PromQL](./monitoring/node/promql-mapping.md)、[节点测试](./monitoring/node/test-harness.md)、[存储 PromQL](./monitoring/storage/promql-mapping.md)、[存储测试](./monitoring/storage/test-harness.md)、[Prometheus 报警](./monitoring/prometheus-alert-rules.md)
- 资源：[Harbor 仓库](./resources/container/harbor-projects.md)、[Harbor 镜像](./resources/container/harbor-repo-artifacts.md)、[镜像推送](./resources/container/image-push.md)
- 工具：[消息流](./tools/message-stream.md)
