# 架构总览

Cyclops 是运维管理平台：为 Prometheus、Alertmanager、Harbor、Kubernetes 等基础设施提供一站式管理界面，并通过各集群里的 agent 部署应用。仓库是 pnpm + Turborepo monorepo，结构遵循《AI-native Monorepo 结构规范》，偏离规范的地方见 [ADR-0001](../adr/0001-monorepo-structure.md)；部署方式的决策见 [ADR-0002](../adr/0002-declarative-deploy-with-agents.md)。

## 目录

```text
.
├── apps/                    # 可部署单元
│   ├── admin/               # 管理后台（Next.js 16 App Router，端口 3000）
│   ├── agent/               # 集群 agent：在目标集群里执行 cyclops 下发的部署指令，转发本集群的指标和日志
│   ├── gateway/             # 观测数据网关：校验 agent 凭证、写上集群标签，再写入 Prometheus / Loki
│   ├── cli/                 # cyclops CLI：把应用仓库的 .cyclops/ 发布到 cyclops 并部署
│   ├── runner/              # 异步任务执行器（BullMQ worker），目前只执行镜像推送
│   ├── aio/                 # admin + runner + Postgres + Redis 一体化镜像（不含应用部署）
│   ├── mqtt-subscriber/     # MQTT 订阅器，把消息写入 Loki
│   ├── mqtt-producer/       # MQTT 生产者，按固定间隔发布心跳消息
│   ├── playground/          # UI 试验场（mock 数据）
│   └── sample-app/          # 用 .cyclops/ 声明部署的样例应用（helm）
├── services/                # @repo/services：业务层，不发布、不单独部署
├── packages/                # 内部共享包，互不嵌套
│   ├── config/              # @repo/config：环境变量（t3 env + Zod）
│   ├── db/                  # @repo/db：Prisma schema 与 client（单独出 db 镜像）
│   ├── redis/               # @repo/redis：共享 ioredis 客户端
│   ├── queue/               # @repo/queue：BullMQ 队列封装
│   ├── agent-protocol/      # @repo/agent-protocol：cyclops ↔ agent 的 MQTT 协议、.cyclops/ 清单的 schema
│   ├── prometheus/ loki/ kubernetes/ ceph/ mqtt/   # 外部系统 client
│   ├── lib/                 # 通用工具函数
│   ├── ui/                  # 组件库（shadcn/ui + Storybook）
│   └── next-config/ next-form/ next-stargate/ next-table/ typescript-config/
├── .cyclops/                # cyclops 用自己部署自己的声明
├── infra/                   # docker compose（本地依赖、aio）、helm（cyclops 自己的 chart）
├── tools/                   # 仓库脚本：dev、ci、codegen、docs、e2e、guild
└── docs/                    # 架构、ADR、规格、实施计划、运维手册
```

## 依赖方向

```text
apps/*  ──>  @repo/services  ──>  @repo/{db, redis, queue, prometheus, loki, kubernetes, ceph, mqtt, agent-protocol}  ──>  @repo/config
  │                                       kubernetes、ceph ──> prometheus
  └──>  @repo/config、lib、ui、next-*
```

- `packages/` 下的包不依赖 `services/` 和 `apps/`。
- apps 不直接使用数据层和外部系统 client，例外：
  - MQTT 桥：mqtt-producer 用 `@repo/mqtt`，mqtt-subscriber 用 `@repo/mqtt`、`@repo/loki`。
  - agent 跑在目标集群里，只用 `@repo/mqtt` 和 `@repo/agent-protocol`，不依赖 services 和数据层。
  - cli 只用 `@repo/agent-protocol`，通过 HTTP 调 cyclops。
  - gateway 是独立服务，不依赖 services 和任何 `@repo/*` 包，凭证通过 HTTP 交给 admin 校验。
- services 的业务域之间只通过对方的 `index.ts` 调用。
- 这些规则由 `pnpm lint:deps`（dependency-cruiser）检查，违规基线 `.dependency-cruiser-known-violations.json` 已清空，现在没有已知违规。

## 运行时

```text
管理集群                                                         目标集群
┌──────────────┐   MQTT（认证 / 授权回调 admin）   ┌────────┐      ┌──────────────────────────┐
│  apps/admin  │◀────────────────────────────────▶│  EMQX  │◀─────│ apps/agent（只出站连接）   │
│  Next.js 16  │                                   └────────┘      │  helm                    │
└──────┬───────┘                                                   └──────────────────────────┘
       │ @repo/services（auth、cyclops、deploy、task、container、tools）
       ▼
┌────────┐ ┌────────┐ ┌───────────────┐        ┌──────────────┐
│Postgres│ │ Redis  │ │ Prometheus、   │        │ apps/runner  │  镜像推送（BullMQ）
└────────┘ └────────┘ │ Loki、Harbor   │        └──────────────┘
                      └───────────────┘
```

- **应用部署**：应用仓库用 `.cyclops/` 声明，`apps/cli` 发布成版本；admin 通过 `@repo/services/deploy` 把指令经 MQTT 下发给目标集群的 agent，agent 执行并主动上报状态。详见 [应用部署](./deploy/overview.md)。
- **镜像推送**：admin 写入任务，runner 消费 Redis 中的 BullMQ 任务，用 Docker 把上传的镜像推到 Harbor。
- **消息流**：mqtt-subscriber 订阅 MQTT topic，把消息通过 `@repo/loki` 写入 Loki；admin 的消息流页面从 Loki 查询。
- **监控**：admin 通过 `@repo/services/cyclops` 查询 Prometheus、Loki、Kubernetes。其他集群的指标和日志由各集群的 Alloy 采集，经 agent 和 `apps/gateway` 写入同一套 Prometheus / Loki，带 `cluster=<集群 id>` 标签，见 [观测数据通道](./deploy/observability.md)。监控页面还没有按集群过滤。
- 没有独立的内部 API 服务，业务层在工作区内直接复用。

## 技术栈

- **框架**：Next.js 16（App Router）、React 19
- **包管理与构建**：pnpm 10、Turborepo、tsup、just、mise
- **UI**：Tailwind CSS 4、shadcn/ui、Radix UI、Storybook
- **数据库**：Postgres、Prisma 7
- **消息**：EMQX（MQTT 5，cyclops ↔ agent）；Redis 7、BullMQ（镜像推送任务）
- **质量工具**：TypeScript、Biome（Ultracite）、Vitest、dependency-cruiser

## 各模块设计

- 部署：[应用部署](./deploy/overview.md)、[观测数据通道](./deploy/observability.md)、[安装和管理 agent](../runbooks/agent.md)
- 监控：[概览 PromQL](./monitoring/glance/promql-mapping.md)、[节点 PromQL](./monitoring/node/promql-mapping.md)、[节点测试](./monitoring/node/test-harness.md)、[存储 PromQL](./monitoring/storage/promql-mapping.md)、[存储测试](./monitoring/storage/test-harness.md)、[Prometheus 报警](./monitoring/prometheus-alert-rules.md)
- 资源：[Harbor 仓库](./resources/container/harbor-projects.md)、[Harbor 镜像](./resources/container/harbor-repo-artifacts.md)、[镜像推送](./resources/container/image-push.md)。管理后台的「镜像仓库」页已按 [ADR-0005](../adr/0005-no-built-in-registry.md) 去掉，这几篇描述的是还留在 `services/container` 和 runner 里的代码，去留未决
- 工具：[消息流](./tools/message-stream.md)
- 已下线（历史参考）：`./application/` 下是旧的 runner + Ansible playbook 部署链路的设计
