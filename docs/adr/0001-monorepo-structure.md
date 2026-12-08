# ADR-0001：Monorepo 结构

- 状态：已采纳（2026-11）
- 实施计划：[plans/archive/2026-11-03-monorepo-restructure.md](../plans/archive/2026-11-03-monorepo-restructure.md)

## 背景

仓库从 next-forge 模板起步，业务层、外部系统 client 和环境变量都堆在 `packages/services` 一个包里，脚本、compose 文件、样例集群散落在根目录、`scripts/` 和 `fixtures/`，也没有给 coding agent 的指令和统一命令。我们按《AI-native Monorepo 结构规范》重组了目录，目标是：agent 找得到上下文、改动边界清晰、每个单元能用同一条命令自检。

## 决策

1. **三层目录**：`apps/` 放可部署单元，顶层 `services/` 放业务层（`@repo/services`），`packages/` 放可复用的底层包。
2. **基础设施和外部系统 client 是 `packages/` 下的独立包**：`config`、`db`、`redis`、`queue`、`prometheus`、`loki`、`kubernetes`、`ceph`、`mqtt`。包之间不嵌套。
3. **`@repo/services` 保持一个 package**，内部按业务域分目录（auth、container、cyclops、health、task、tools），域边界由 dependency-cruiser 检查，不拆成每个域一个包。
4. **依赖方向由机器检查**：`pnpm lint:deps`（dependency-cruiser）在 `just check` 和 CI 里运行；上线时把现有违规记成基线，之后已逐项清空。
5. **agent 指令按目录放 `AGENTS.md`**，同目录 `CLAUDE.md` 是软链；统一命令入口是 `just`，工具链版本由 `mise.toml` 锁定。
6. ~~**`apps/sample-app-cluster` 放在 `apps/`**：它是 runner 的部署目标样例，单独构建、单独发版（`cluster` 镜像）。~~ 已被 [ADR-0002](./0002-declarative-deploy-with-agents.md) 取代：`sample-app-cluster` 和 cluster 镜像已删除，样例应用是 `apps/sample-app`、`apps/sample-app-compose`。
7. **文档按用途分目录**：`architecture/`、`specs/`、`adr/`、`plans/`、`runbooks/`，加 `glossary.md`；链接由 `tools/docs/check-links.ts` 检查。

> 修订（2026-12-05）：`apps/runner`、`packages/queue`，以及 `@repo/services` 里的 `container`、`task` 两个域已删除，见 [ADR-0005](./0005-no-built-in-registry.md)。上面第 2、3 条里提到它们的地方按此理解。
>
> 修订（2026-12-08）：`packages/db` 不再单独发版、出镜像，同步 schema 的 prisma 并进了 admin 镜像；`apps/aio` 已删除，见 [ADR-0007](./0007-release-artifacts.md)。

## 偏离规范的地方

规范是通用模板，下面几处是有意为之，**不要照着规范改回去**：

| 规范的做法 | 这里的做法 | 原因 |
| --- | --- | --- |
| 底层基础设施放 `services/platform/{db,config,redis,queue,…}` | 放 `packages/` 下，各自是独立包 | 和 haivivi-next 的布局一致；避免 `services/` 包里再嵌套包（`db` 当初要单独发版、出镜像；现在随 admin 发版，见 [ADR-0007](./0007-release-artifacts.md)） |
| `services/<domain>/` 每个域一个单元 | `services/` 是一个 package，域是目录 | 单包内的域边界 dependency-cruiser 已经能管 |
| 域内统一 `service.ts / repo.ts / types.ts / errors.ts` | 保留现有按功能命名（`list.ts`、`client.ts` …） | 批量改名是纯机械改动，和结构调整混在一起不好审，留到逐域清理违规时做 |
| `infra/` 放所有部署相关文件 | `sample-app-cluster` 放 `apps/` | `infra/` 是 cyclops 自己的部署配置；样例集群是被部署的目标，放进去会被误认为 cyclops 的部署文件 |
| `docker-bake.hcl` 放 `infra/docker/` | 留在仓库根目录 | bake 的 context 相对路径要随之调整，CI 恢复前无法验证，风险大于收益 |
| 设 `contracts/`、`packages/tokens`、Code Connect | 暂不设 | 仓库是纯 TS，没有第二种语言的消费方；也还没有 Figma Variables 作为设计真源 |

## 否掉的方案

- **把 `packages/services` 整个搬到 `services/` 而不拆**：外部系统 client 和 env 会继续混在业务层里，apps 也会继续经由 services 子路径直连 client，边界无法用 lint 表达。
- **只用 `turbo boundaries`**：它只能管包与包之间，管不到 `@repo/services` 内部域之间的边界，已删除。
- **在 workflow 里写 `paths:` 过滤做增量 CI**：目录一调整就容易失效。后续如需增量，用 `turbo run --affected`。

## 后果

- 新增外部系统 client 时，在 `packages/` 下新建一个包，不要放进 `services/`。
- 基线里的违规（admin 直连 `@repo/prometheus`、`@repo/loki`，`cyclops ↔ task` 循环依赖，跨域引用内部文件）已经清掉，基线为空。`task` 不再依赖 `cyclops`，`SseChunk` 归 `task` 所有。
- `@repo/config` 目前只是原样搬过来的 `env.ts`；admin 自己的 `env.ts` 和 db、redis、queue 直接读 `process.env` 的做法还没有统一。
