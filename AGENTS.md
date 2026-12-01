# AGENTS.md

## Project

Cyclops 是运维管理平台：为 Prometheus、Alertmanager、Harbor、Kubernetes 等基础设施提供一站式管理界面，并通过各环境里的 agent 部署应用。
pnpm + Turborepo monorepo，主语言 TypeScript（strict、ESM）。应用部署见 [ADR-0002](docs/adr/0002-declarative-deploy-with-agents.md)：应用仓库用 `.cyclops/` 声明，cyclops 经 MQTT 下发给目标环境里的 agent。

## Map

```text
apps/         可部署单元
  admin/        Next.js 16 管理后台（App Router，端口 3000）
  runner/       BullMQ worker，执行镜像推送任务（应用部署已改由 agent 执行）
  aio/          admin + runner 一体化镜像
  mqtt-*/       MQTT 桥：producer 发心跳，subscriber 转写 Loki
  agent/        环境 agent：跑在目标集群 / docker 主机里，执行 cyclops 下发的部署指令，转发本环境的指标和日志（ADR-0002）
  gateway/      观测数据网关：校验 agent 凭证、写上环境标签，再写入 Prometheus / Loki
  cli/          cyclops CLI：把应用仓库的 .cyclops/ 发布到 cyclops 并部署
  sample-app*/  用 .cyclops/ 声明部署的样例应用（helm、compose）
  playground/   UI 试验场
services/     @repo/services：业务层（TS only，不发布、不单独部署）
packages/     内部共享包（private，不发布；db 单独出镜像）
  config/       @repo/config：环境变量
  db/ redis/ queue/  数据层：Prisma、ioredis、BullMQ
  prometheus/ loki/ kubernetes/ ceph/ mqtt/  外部系统 client
  lib/ ui/ next-*/ typescript-config/
tools/        仓库脚本：dev/、ci/（镜像指纹）、codegen/、docs/（链接检查）、ai/（agent 配置同步、hooks）、guild/
infra/        docker compose（本地依赖、aio）、helm（cyclops 自己的 chart）
docs/         architecture/ 架构与模块设计，specs/ 产品规格，adr/ 决策记录，plans/ 实施计划，runbooks/ 运维
```

结构的决策和有意偏离规范的地方见 [ADR-0001](docs/adr/0001-monorepo-structure.md)，不要照着通用规范改回去。

## Rules

- 依赖方向：`apps → @repo/services → @repo/{db,redis,queue,prometheus,loki,kubernetes,ceph,mqtt} → @repo/config`。`packages/` 下的包不得依赖 `services/` 和 `apps/`。
- apps 不写业务逻辑，数据和外部系统都经由 `@repo/services`，代码里不直接 import 数据层（`@repo/db`、`@repo/redis`、`@repo/queue`）和外部系统 client。例外：mqtt-producer / mqtt-subscriber 是 MQTT 桥，可以直接用 `@repo/mqtt`、`@repo/loki`；agent 跑在目标环境里，只用 `@repo/mqtt` 和 `@repo/agent-protocol`，不依赖 services；gateway 是独立服务，不依赖 services 和任何 `@repo/*` 包。admin 需要的告警、日志类型和函数从 `@repo/services/cyclops` 转出。
- services 的业务域之间通过对方的 `index.ts` 调用，不新增循环依赖。
- 以上依赖规则由 `pnpm lint:deps`（dependency-cruiser，规则在 `.dependency-cruiser.cjs`）检查。违规基线 `.dependency-cruiser-known-violations.json` 已清空；不要往里加条目来绕过检查，新违规要在代码里解决。
- 外部输入（HTTP、表单、MQTT、队列、环境变量）在边界用 Zod 校验；禁止 `any`。
- lint 和格式化用 Biome（ultracite 预设），不要引入 ESLint / Prettier。
- 不要手改生成产物：`packages/db/generated/`、`.next/`、`dist/`、`packages/ui/components/shadcn/`（用 `pnpm bump-ui` 更新）、`.codex/config.toml`。
- agent 配置的正本是各级 `AGENTS.md`、`.agents/skills/`、`.mcp.json`；`CLAUDE.md`、`.claude/skills`、`.codex/config.toml` 由 `tools/ai/sync.sh` 生成。新增单元的 `AGENTS.md` 后执行 `just setup`。
- 不要读取或输出 `.env`、`.secrets/` 下的内容；需要变量名时看 `.env.example`。
- 新单元如需使用非 TS 语言，先在 `docs/` 写决策记录。
- 提交信息用 Conventional Commits（release-please 据此发版）：`feat`/`fix` 会触发发版，纯结构调整用 `refactor`/`chore`。

## Commands

```bash
just setup          # 安装工具链（mise）和依赖、生成 agent 配置；新建 worktree 后先跑这个
just services-up    # 启动本地 Postgres、Redis、Bull Board
just db-push        # 同步 Prisma schema 到本地库
just dev            # 启动 admin + runner
just check          # 改完代码必须通过：biome + typecheck + 依赖方向 + 文档链接 + test
just gen            # prisma generate
```

`just --list` 看全部命令。Claude Code 编辑文件后会由 hook 自动用 biome 格式化；没有 hook 的工具（如 Codex）改完代码后执行 `just fmt <文件>` 或 `just fix`。单元内也有 justfile（如 `apps/admin`），在该目录下执行 `just check` 只检查本单元。

## Where to look

- 当前目录及上级目录的 `AGENTS.md`
- [README.md](README.md)：本地开发、环境变量
- `.agents/skills/`：可复用的工作流程（改 schema、做 admin 功能、发版）
- [docs/index.md](docs/index.md)：文档地图
- [docs/architecture/overview.md](docs/architecture/overview.md)：目录、依赖方向、运行时架构；各模块设计在 `docs/architecture/<模块>/`
- `docs/specs/`：产品规格，`docs/specs/current/` 描述系统当前行为
- `docs/adr/`：架构决策。想改结构或推翻既有做法之前先读，尤其是 [ADR-0001](docs/adr/0001-monorepo-structure.md)
- [docs/glossary.md](docs/glossary.md)：领域术语
- `docs/runbooks/`：部署、AIO、CI、发版
