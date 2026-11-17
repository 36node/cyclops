# Cyclops 工程结构重组实施计划

> 状态：已完成（2026-11）。阶段 1、2a–2f、3、5 在 [36node/cyclops#16](https://github.com/36node/cyclops/pull/16) 实施，基线里的 30 条依赖违规也已清空；阶段 4、6 按计划不做；可选阶段 8（CI 按受影响单元运行）后来单独实施，见 [CI runbook](../../runbooks/ci.md#8-pr-上-typecheck--test-只跑受影响的包)；阶段 7（按需补 `AGENTS.md`）和 `.mcp.json` 的 server 选型不再跟踪，需要时另开计划
> 依据：《AI-native Monorepo 结构规范》（下称“规范”），布局参考 haivivi-next
> 范围：目录结构、agent 指令、统一命令、依赖方向 lint、文档归位。不改业务逻辑。
> 不在范围：仓库迁移到 36node 后遗留的 CI 问题（自托管 runner `arc-runners-haivivi-nb`、新仓库 secrets）。本计划只说明每一步对 CI 的影响，不负责修复 CI。

## 实施记录

与计划不同的地方：

- 阶段 1：`apps/admin`、`services` 的 justfile 加了 `lint`（biome），`check` = lint + typecheck（+ test）
- 阶段 2b：`packages/prometheus` 的 `index.ts` 补导出了 `range`，ceph 的三处 import 合并为 `@repo/prometheus`
- 阶段 2c：`tools/dev/setup-env.sh` 在软链目标层级不对时会重建（搬目录后旧软链会失效）
- 阶段 2d：多加了 `repo-deps-declared` 规则：`@repo/*` 解析不到（通常是没写进 package.json）也报错，否则未声明依赖的违规会被漏掉。`services/scripts` 不受域边界规则约束。基线 30 条
- 阶段 2e：`dev-services.sh` 用 `--project-directory` 指向仓库根目录，compose 的项目名、volume、`.env` 查找都和搬迁前一致；`compose.aio.yaml` 显式加 `name: cyclops`；根 package.json 加 `private: true`；`tools/codegen/generate-role.ts` 的输出路径改为 `services/auth/role.ts`
- 阶段 2f：`setup-env.sh` 只给有 package.json 的 app 建 `.env` 软链，cluster 的 `.dockerignore` 加了 `.env`
- 阶段 3：链接检查脚本是 `tools/docs/check-links.mjs`（不依赖 Node 的 TS 类型剥离），`pnpm lint:docs`，也接进了 CI
- 阶段 5：`.mcp.json` 先留空，等团队确认 server；CI 加了 agent 配置一致性检查

## 修订记录

第一版把 db、redis、mq、config 和外部系统 client 都放进 `services/platform/`。审阅后改为以下做法：

- **不设 `platform/` 层**。
- **基础设施一律是 `packages/` 下的独立包**，与 haivivi-next 一致。db、redis 原地不动，mq 原地改名为 queue，都不再搬进 services；`env.ts` 抽成 `@repo/config`；prometheus、loki、kubernetes、ceph、mqtt 五个 client 各抽成一个包。
- **`@repo/services` 只放业务**，并搬到顶层 `services/`（规范的做法；haivivi-next 仍在 `packages/services`）。
- 这样就**没有包嵌套**。原阶段 2b（搬 db，涉及 release-please、Docker、fingerprint）整段删除，ADR-0002 也不用写。
- `fixtures/sample-app-cluster` 改放 `apps/`，不放 `infra/`。
- `packages/mq` 改名为 `packages/queue`（`@repo/queue`），与 haivivi-next 对齐。

## 0. 现状盘点要点

只列影响计划的事实。

| 项 | 现状 | 对计划的影响 |
|---|---|---|
| 工作区 | `pnpm-workspace.yaml`：`apps/*`、`packages/*`、`packages/services/*`（最后一项下面并没有 package.json） | 搬迁时改 glob，并重新生成 lockfile |
| `@repo/services` | `packages/services` 是**一个** package，靠 `exports` 子路径对外（`./cyclops`、`./prometheus` 等），内部按目录分域。业务域：auth、container、cyclops、task、tools；外部系统 client：prometheus、kubernetes、loki、mqtt、ceph；另有 `env.ts`（t3 env，34 个变量） | client 和 `env.ts` 抽成独立包；剩下的业务部分整包搬到 `services/` |
| client 之间的依赖 | prometheus、loki、mqtt 只依赖 `../env`；kubernetes 依赖 env 和 prometheus（`node/list.ts`）；ceph 只依赖 prometheus（含 `prometheus/range`、`prometheus/types` 子路径） | 拆出来后是 `kubernetes → prometheus`、`ceph → prometheus` 两条包间依赖，都在 `packages/` 内部，合规 |
| 要改的 import | 外部调用方：`@repo/services/{prometheus,loki,mqtt,env}` 共 17 行、13 个文件（admin 11 个，mqtt-producer、mqtt-subscriber 各 1 个）。services 内部：业务域用相对路径引用 env 8 行、prometheus 9 行、kubernetes 11 行、loki 4 行、ceph 3 行；client 之间约 10 行 | 阶段 2b 的改动量，全部用 `tsc` 报错驱动 |
| 环境变量读取 | `packages/services/env.ts` 是 services 的读取点；`apps/admin/env.ts` 另有一份（含 admin 专用变量，和前者有 3 个重复：`PROMETHEUS_*`、`TEST_HARNESS_ENABLED`、`SHARE_PATH`）；db、redis、mq、runner 直接读 `process.env` | 阶段 2b 只把 `env.ts` 原样搬进 `@repo/config`；合并 admin 的 env、让 db 等改读 config 放到“暂不做” |
| tsconfig 别名 | admin、playground、runner、mqtt-* 的 tsconfig 都有 `"@repo/*": ["../../packages/*"]`；`packages/ui`、`packages/next-table` 的源码里有 `@repo/ui/...`、`@repo/next-table/...` 自引用（ui 没有 `exports`，也没有声明对 `@repo/lib` 的依赖） | **admin 依赖这条别名才能编译**：`@repo/lib`、`@repo/db` 没写进 package.json，`@repo/services/auth`、`/auth/client`、`/env` 不在 `exports` 里；admin 打包 ui 源码时，ui 的自引用也靠这条别名解析。所以别名不能直接删，要先补齐声明，再收窄（阶段 2a） |
| Next 构建 | admin 用 Next 16.2（Turbopack），`@repo/next-config` 里没有 `transpilePackages`。目前 workspace 包的 TS 源码都是经别名解析进来的 | 别名收窄后，`@repo/services` 和新包改走 pnpm 链接解析，要实际构建确认仍会被编译（阶段 2a 的风险项） |
| 现存依赖违规 | `cyclops ↔ task` 循环依赖；`container → cyclops/*`、`task → cyclops/*` 绕过 `index.ts`；admin 直接 import `@repo/db`（1 处）；admin 的 health 路由直接 import `@repo/redis` 和 `@repo/services/cyclops/db`；admin 直接 import 底层 client `@repo/services/prometheus`（10 处，8 处是 `import type`）、`/loki` | admin → db、redis 在阶段 2a 清掉；其余在依赖 lint 上线时用 baseline 锁住 |
| release-please 组件 | `apps/admin`、`apps/runner`、`apps/aio`、`apps/mqtt-subscriber`、`apps/mqtt-producer`、`packages/db`、`fixtures/sample-app-cluster`（`package-name: cluster`，simple 类型） | manifest 和 config 的键都是路径；`release.yml` 用 `steps.release.outputs['<路径>--…']` 取输出。tag 由 `package-name` 决定（如 `db-v1.1.0`），**路径改了 tag 不变**。新布局下只有 sample-app-cluster 一个组件要改路径 |
| Docker | 根目录 `docker-bake.hcl`，context 是 `.`（cluster 例外，context 是它自己的目录）；runner、aio、db 的 Dockerfile 从 `packages/db/...` COPY | db 不搬，这些都不用改；只有 cluster 的 context 要改 |
| CI 路径过滤 | `ci.yml` **没有任何 `paths:` 过滤**，每次都跑全量 lint、typecheck、test、build。镜像是否重建由 `scripts/docker-image-fingerprint.sh` 的输入路径清单决定（admin 取 `.next/standalone`，runner 和 mqtt-* 取 `dist`，都是构建产物，不受源码目录变化影响） | 要改的只有 cluster 的输入路径和脚本自身的位置 |
| 文档 | `docs/prd/{current,features}`、`docs/engineering/**`、`docs/installation.md`、`docs/aio.md`、`docs/_sidebar.md`；`.github/workflows/ci.md`、`release.md` 也是文档 | 文档里有大量指向 `packages/services/...` 的相对链接，搬代码和搬文档都会断链 |
| agent 指令 | 没有 AGENTS.md / CLAUDE.md / .claude / .agents / .mcp.json；只有一份未填写的模板 `.cursorrules.example` | 阶段 1 从零新建 |
| 工具链 | `engines.node >=22.12`、`packageManager pnpm@10.28.1`；Dockerfile 用 node 22；本机是 node 24；没装 just 和 mise | mise 锁定 node 22，让本地和生产一致 |
| 遗留物 | 根 `package.json` 的 `name: next-forge`、`bin`；根 `tsup.config.ts`；`scripts/index.ts`、`initialize.ts`、`update.ts`、`utils.ts`（next-forge CLI 模板残留）；根 `package.json` 里有 `turbo boundaries` 脚本 | 阶段 2d、2e 清理 |
| `fixtures/accounts` | 全仓库没有任何引用 | 阶段 2e 删除 |
| 打包方式 | runner、mqtt-* 的 tsup 配置是 `noExternal: [/.*/]`，`@repo/*` 全部打进 `dist`，Dockerfile 只 COPY `dist` | 新包也会被打进去，只要声明了依赖就能解析；需要重新构建验证 |

## 1. 目标结构

```text
cyclops/
├── AGENTS.md / CLAUDE.md -> AGENTS.md / README.md
├── mise.toml / justfile / pnpm-workspace.yaml / turbo.json / biome.jsonc
├── .dependency-cruiser.cjs + .dependency-cruiser-known-violations.json
├── docker-bake.hcl                  # 暂留根目录（见 §4 “暂不做”）
├── apps/
│   ├── admin/  runner/  aio/  mqtt-producer/  mqtt-subscriber/  playground/
│   └── sample-app-cluster/          # 原 fixtures/sample-app-cluster；Python + Ansible + Helm，不走 pnpm
├── services/                        # @repo/services，一个 package，只放业务
│   ├── AGENTS.md  package.json  tsconfig.json  index.ts  types.ts  pagination.ts
│   ├── auth/  container/  cyclops/  health/  task/  tools/
│   └── scripts/                     # seed / reset 脚本（依赖业务函数）
├── packages/                        # 全部是独立包，互不嵌套
│   ├── AGENTS.md
│   ├── config/                      # @repo/config（新）：原 services/env.ts
│   ├── db/  redis/  queue/          # @repo/db、@repo/redis 原地不动；queue 由 mq 改名
│   ├── prometheus/  loki/  kubernetes/  ceph/  mqtt/   # 新：外部系统 client，各自一个包
│   └── lib/  ui/  next-config/  next-form/  next-stargate/  next-table/  typescript-config/
├── infra/
│   ├── docker/compose.dev.yaml  compose.aio.yaml
│   └── k8s/cyclops-deployer.yaml  cyclops-kubeconfig.sh
├── tools/
│   ├── ai/sync.sh
│   ├── ci/docker-image-fingerprint.sh  setup-github.sh
│   ├── dev/setup-env.sh  dev-services.sh  generate-password-rsa-keys.sh
│   ├── codegen/generate-role.ts
│   └── guild/pull-guild-tickets.ts  push-guild-ticket.ts
├── turbo/generators/                # turbo gen 固定读这个位置，不动
├── docs/
│   ├── index.md  glossary.md
│   ├── architecture/  adr/  specs/  plans/  runbooks/
├── .agents/skills/  .claude/{settings.json, skills -> ../.agents/skills}
├── .mcp.json  .codex/config.toml（生成）
└── .github/workflows/
```

包之间的依赖方向（箭头表示“可以依赖”）：

```text
apps/*  ──>  @repo/services  ──>  @repo/{db, redis, queue, prometheus, loki, kubernetes, ceph, mqtt}  ──>  @repo/config
  │                                       kubernetes、ceph ──> prometheus
  └──>  @repo/config、lib、ui、next-*     （apps 不直接用数据层和 client，见阶段 2d）
```

`packages/` 下的包不能依赖 `services/` 和 `apps/`。db、redis、queue 目前直接读 `process.env`，暂不改为依赖 `@repo/config`（见 §4）。

## 2. 映射表

### 2.1 代码单元

| 现位置 | 新位置 | 包名 | 说明 |
|---|---|---|---|
| `apps/admin` | 不动 | admin | 加 `AGENTS.md`、`justfile` |
| `apps/runner` | 不动 | runner | 加 `AGENTS.md`、`justfile`（阶段 7 按需） |
| `apps/aio`、`mqtt-producer`、`mqtt-subscriber`、`playground` | 不动 | — | mqtt-* 的 import 改为 `@repo/mqtt`（subscriber 还有 `@repo/loki`） |
| `packages/services/{auth,container,cyclops,task,tools}` | `services/<同名>` | `@repo/services` | 业务域。`cyclops/` 是一个大域，下面有 application、application-hook、config-audit、glance、node、storage，暂时不拆平（见 §4） |
| 新建 | `services/health/` | `@repo/services` | 新的 health 域：汇总 redis、db 健康检查，admin 的 `/health` 路由只调它 |
| `packages/services/{index,types,pagination}.ts` | `services/` 根 | `@repo/services` | — |
| `packages/services/scripts` | `services/scripts` | — | 依赖业务函数，留在 services |
| `packages/services/env.ts` | `packages/config/env.ts` | `@repo/config`（新） | 原样搬，继续导出 `env`。依赖 `@t3-oss/env-nextjs`、`zod` |
| `packages/services/prometheus` | `packages/prometheus` | `@repo/prometheus`（新） | 依赖 `@repo/config` |
| `packages/services/kubernetes` | `packages/kubernetes` | `@repo/kubernetes`（新） | 依赖 `@repo/config`、`@repo/prometheus`、`@kubernetes/client-node` |
| `packages/services/loki` | `packages/loki` | `@repo/loki`（新） | 依赖 `@repo/config`、`ws` |
| `packages/services/mqtt` | `packages/mqtt` | `@repo/mqtt`（新） | 依赖 `@repo/config`、`mqtt` |
| `packages/services/ceph` | `packages/ceph` | `@repo/ceph`（新） | 依赖 `@repo/prometheus`。它是基于 PromQL 的 ceph 指标查询，没有业务含义 |
| `packages/db` | 不动 | `@repo/db` | release-please 组件，单独出 `db` 镜像，一切照旧 |
| `packages/redis` | 不动 | `@repo/redis` | — |
| `packages/mq` | `packages/queue` | `@repo/queue`（由 `@repo/mq` 改名） | 代码里只有 3 处引用，另有 README 和 `packages/redis/index.ts` 注释里的路径 |
| `packages/lib`、`ui`、`next-*`、`typescript-config` | 不动 | — | 都不依赖 services 和 apps，符合规范 |
| `fixtures/sample-app-cluster` | `apps/sample-app-cluster` | release 组件 `cluster` | 它是给 runner 当部署目标的样例集群镜像，能单独构建和发版，性质接近 `apps/playground`。不放 `infra/`，因为 `infra/` 是 cyclops 自己的部署配置，放进去会被误认为 cyclops 的部署文件 |
| `fixtures/accounts` | 删除 | — | 没有任何引用 |
| `scripts/docker-image-fingerprint.sh`、`setup-github.sh` | `tools/ci/` | — | — |
| `scripts/setup-env.sh`、`dev-services.sh`、`generate-password-rsa-keys.sh` | `tools/dev/` | — | `postinstall` 和 README 同步改 |
| `scripts/generate-role.ts` | `tools/codegen/` | — | `services/auth/role.ts` 文件头注释同步改 |
| `scripts/pull-guild-tickets.ts`、`push-guild-ticket.ts` | `tools/guild/` | — | 根 `package.json` 的 `guild:*` 脚本同步改 |
| `scripts/cyclops-deployer.yaml`、`cyclops-kubeconfig.sh` | `infra/k8s/` | — | 在目标集群里给 cyclops 建 RBAC 和 kubeconfig，属于 cyclops 的部署配置 |
| `scripts/{index,initialize,update,utils}.ts`、根 `tsup.config.ts` | 删除 | — | next-forge 模板残留；根 `package.json` 的 `name` 改成 `cyclops`，删掉 `bin`、`files` |
| `docker-compose.yaml` | `infra/docker/compose.dev.yaml` | — | `tools/dev/dev-services.sh` 改成用 `-f` 指定文件 |
| `docker-compose.aio.yaml` | `infra/docker/compose.aio.yaml` | — | volume 里的相对路径（`./apps/admin/data/...`、`./apps/aio/mini-config.yaml`）改成 `../../apps/...` |
| `.cursorrules.example` | 删除 | — | 有用的内容并入 AGENTS.md |
| `.guild/`、`.vscode/`、`.husky/`、`turbo/generators/` | 不动 | — | `.vscode/settings.json` 里的路径到时检查一遍 |

### 2.2 文档

| 现位置 | 新位置 | 说明 |
|---|---|---|
| `docs/index.md` | 不动，重写成文档地图 | 链到 architecture、specs、runbooks、adr、glossary |
| `docs/_sidebar.md` | 删除 | 仓库里没有 docsify 部署 |
| `docs/installation.md`、`docs/aio.md` | `docs/runbooks/` | README 里的链接同步改 |
| `.github/workflows/ci.md`、`release.md` | `docs/runbooks/ci.md`、`release.md` | — |
| `docs/prd/current/**` | `docs/specs/current/**` | 描述系统当前行为与验收标准 |
| `docs/prd/features/<日期>-<名称>.md` | `docs/specs/<日期>-<名称>/spec.md` | 一个功能一个目录，以后截图放 `screens/` |
| `docs/prd/index.md` | `docs/specs/index.md` | 保留“以 current 为准”的说明 |
| `docs/engineering/{monitoring,resources,application,tools}/**` | `docs/architecture/<同名>/**` | 模块设计、数据源、PromQL 映射 |
| `docs/engineering/application/status/service-list-plan.md`、`config/application-variable-edit-plan.md` | `docs/plans/archive/` | 已完成的 plan，按规范归档 |
| README 的“项目结构 / 架构概览”两节 | `docs/architecture/overview.md` | README 只留快速开始和链接 |
| 新建 | `docs/glossary.md` | 应用、Playbook、Hook、Runner、Glance、Test Harness、cluster 镜像等术语 |
| 新建 | `docs/adr/0001-monorepo-structure.md` | 记录本计划的关键决策、偏离规范的地方和被否掉的方案（见阶段 3） |

### 2.3 新建项

| 文件 | 阶段 | 内容 |
|---|---|---|
| `AGENTS.md` + `CLAUDE.md` 软链 | 1 | 按规范 §8 模板写，约 80 行：项目、地图、规则、命令、去哪里找 |
| `packages/services/AGENTS.md`（阶段 2c 随目录搬到 `services/`） | 1 | 只放业务；域之间只走 `index.ts`；配置只从 `@repo/config` 读，不直接读 `process.env`；外部系统只经由 `@repo/<client>` 访问；错误约定 |
| `packages/AGENTS.md` | 1 | 这里的包都是内部共享库，暂不发布（db 镜像除外）；不得依赖 services、apps；改导出要同步所有调用方；新加外部系统 client 就新建一个包，不要塞进 services |
| `apps/admin/AGENTS.md` | 1 | Next.js 约定、feature 目录结构、“改 X 前先读 docs/architecture/Y”；数据和外部系统一律经由 `@repo/services` |
| `apps/sample-app-cluster/AGENTS.md` | 2f | 它是测试用的部署目标，不属于 cyclops 运行时；用 Python 和 Ansible，不走 pnpm；单独发版 |
| `justfile`（根） | 1 | `setup / dev / services-up / services-down / check / test / gen / db-push / db-studio` |
| `apps/admin/justfile`、`packages/services/justfile` | 1 | `dev / test / lint / check`，用 `pnpm --filter` 转调 |
| `mise.toml` | 1 | `node = "22"`（具体小版本和 Dockerfile 基础镜像对齐）、`pnpm = "10.28.1"`、`just` |
| `packages/{config,prometheus,loki,kubernetes,ceph,mqtt}/{package.json,tsconfig.json}` | 2b | 照 `packages/redis` 的写法：`private: true`、`exports`、`typecheck` 和 `clean` 脚本 |
| `.dependency-cruiser.cjs` + known-violations baseline | 2d | 见阶段 2d |
| `.agents/skills/`、`.claude/skills` 软链 | 5 | 先从现有文档提炼 2～3 个 skill（见阶段 5） |
| `.mcp.json`、`.codex/config.toml`（生成）、`tools/ai/sync.sh` | 5 | — |
| `.claude/settings.json` | 5 | 只放调用 `tools/` 脚本的 hook；每个 hook 都要有对应的 `just` 命令 |

## 3. 分阶段实施

每个阶段一个 PR，能单独合并、单独验证、单独 `git revert`。顺序按规范 §9。阶段 2 拆成 6 个小 PR，让 import、release、Docker 三类影响错开。

所有搬迁类 PR 都用 `git mv`，保留文件历史。commit type 用 `refactor:` 或 `chore:`，release-please 不会因此发版。每个搬迁 PR 的通用验证清单：

- [ ] `pnpm install`，并提交更新后的 `pnpm-lock.yaml`（lockfile 的 `importers` 键就是目录路径，不重新生成的话 CI 的 `--frozen-lockfile` 直接失败）
- [ ] `just check`（阶段 1 之后可用）：`pnpm check` + `pnpm typecheck` + `pnpm test`
- [ ] `pnpm build:ci`
- [ ] `git grep` 旧路径没有残留（下面每个阶段写了具体关键词）

按决策 7，CI 恢复之前也先合并：涉及镜像和发版的阶段（2e 的 fingerprint 路径、2f）靠本地 `docker buildx bake` 和 release-please dry-run 验证。

---

### 阶段 1：agent 指令 + 统一命令 + 工具链锁定（规范 §9-1）

**不搬任何文件。**

1. 新建根 `AGENTS.md`，`ln -s AGENTS.md CLAUDE.md`
2. 新建 `packages/services/AGENTS.md`、`packages/AGENTS.md`、`apps/admin/AGENTS.md`，每个都配同目录的 `CLAUDE.md` 软链。其他单元按规范 §9-7 的“犯错再补”，这次不铺
3. 新建根 `justfile`，只包一层现有 pnpm 脚本，不改它们的行为：
   - `setup`：`mise install && pnpm install`（阶段 5 起加上 `tools/ai/sync.sh`）
   - `check`：`pnpm check && pnpm typecheck && pnpm test`（阶段 2d 起加上 `pnpm lint:deps`）
   - `gen`：`pnpm --filter @repo/db build`（prisma generate）
   - `dev`、`test`、`services-up`、`services-down`、`db-push`、`db-studio`
4. 新建 `apps/admin/justfile`、`packages/services/justfile`
5. 新建 `mise.toml`
6. 删除 `.cursorrules.example`

- **CI 影响**：无。CI 继续直接调 pnpm，`just` 只是本地入口，两边跑的命令相同
- **Docker / release-please / import 影响**：无
- **验证**：`just check` 和 `pnpm check && pnpm typecheck && pnpm test` 结果一致；`readlink CLAUDE.md` 输出 `AGENTS.md`；把根 `AGENTS.md` 和 `apps/admin/AGENTS.md` 拼起来，确认远低于 32KiB
- **回滚**：revert 即可，没有任何运行时影响

---

### 阶段 2a：补齐依赖声明、收窄 tsconfig 别名、挪走 health 检查

**不搬目录。** 目的是让 `@repo/services` 和后面新建的包不再靠 `"@repo/*": ["../../packages/*"]` 这条别名解析，而是走 pnpm workspace 链接加 `exports`。这样 2b、2c 搬目录时，调用方只受 `exports` 约束。

1. `packages/services/package.json` 的 `exports` 补上 `./auth`、`./auth/*`、`./env`（`./env` 只是过渡，2b 删除）
2. `apps/admin/package.json` 声明 `@repo/lib`；`packages/ui`、`packages/next-table` 用到的 `@repo/lib` 也补上声明
3. `apps/admin/features/container/action.ts` 不再从 `@repo/db` 拿 `TaskType`，改由 `@repo/services/task` 转出
4. 新建 health 域（决策 6）：`packages/services/health/index.ts` 导出 `checkHealth()`，内部调 `@repo/redis` 的 `checkRedisHealth` 和 `@repo/db` 的 `checkDbHealth`（现在 admin 是经 `@repo/services/cyclops/db` 子路径拿到后者的，这个子路径的唯一调用方就是 health 路由）。`exports` 加 `./health`。admin 的 `app/health/route.ts` 只 import `@repo/services/health`，admin 的 package.json 去掉 `@repo/redis`（如有）。至此 admin 不再直接碰 db 和 redis
5. 别名的处理：
   - admin：把通配的 `"@repo/*"` 换成只列 ui、next-table、lib、next-config、next-stargate 这几个包，裸包名和子路径都要列（`@repo/ui/*` 匹配不到裸的 `"@repo/ui"`）：`"@repo/ui": ["../../packages/ui"]`、`"@repo/ui/*": ["../../packages/ui/*"]`，其余同理。ui 和 next-table 的自引用还要靠它。`@repo/services` 和 2b 新建的包不进别名，一律走 workspace 链接
   - runner、mqtt-producer、mqtt-subscriber：直接删掉 `"@repo/*"`（它们声明了所有用到的依赖）
   - playground：只用留在 `packages/` 的包，不动
   - 根治办法是给 ui、next-table 加 `exports`，自引用就不再需要别名，但这会动到 ui 的 136 处 import，所以放到“暂不做”

- **风险**：admin 用 Turbopack 构建，`@repo/services` 改走 pnpm 链接后，要确认它的 TS 源码仍会被编译。如果构建报“无法解析 TS 语法”之类的错误，在 admin 的 `next.config.ts` 里给 `nextConfig` 加上 `transpilePackages: ["@repo/services", ...]`（2b 新建的包也加进去）
- **import 影响**：admin 2 个文件（`action.ts`、`health/route.ts`）
- **Docker 影响**：standalone 产物里的文件追踪可能变化，需要实际构建验证
- **验证**：通用清单 + `BUILD_STANDALONE=true pnpm --filter admin build`，再 `docker buildx bake admin runner` 本地构建，`docker run` admin 访问 `/health` 返回正常；runner 和 mqtt-* 的 `tsup` 产物能跑起来
- **回滚**：revert

---

### 阶段 2b：抽出 `@repo/config` 和五个 client 包

**`@repo/services` 留在原位，只把底层部分搬出来。** 拆成两个 commit：先 config，再 client。审阅压力大的话，也可以拆成两个 PR。

1. 新建 `packages/config`：
   - `git mv packages/services/env.ts packages/config/env.ts`
   - 加 `index.ts`：`export { env } from "./env"`
   - `package.json`：`name: @repo/config`、`exports: { ".": "./index.ts" }`，依赖 `@t3-oss/env-nextjs`、`zod`
   - 内容不改。导出名仍是 `env`，不改成 haivivi-next 的 `config` 写法（见 §4）
2. 新建五个 client 包，每个都是 `git mv packages/services/<name> packages/<name>`，再加 package.json 和 tsconfig：
   - `@repo/prometheus`：依赖 `@repo/config`。`index.ts` 补上 ceph 用到的 `range`、`types` 导出，不对外暴露子路径
   - `@repo/kubernetes`：依赖 `@repo/config`、`@repo/prometheus`、`@kubernetes/client-node`
   - `@repo/loki`：依赖 `@repo/config`、`ws`，devDependencies 加 `@types/ws`
   - `@repo/mqtt`：依赖 `@repo/config`、`mqtt`
   - `@repo/ceph`：依赖 `@repo/prometheus`
   - 包内 `../env`、`../../env` 改为 `@repo/config`；`../../prometheus`、`../../prometheus/range` 等改为 `@repo/prometheus`
3. `packages/services/package.json`：
   - `exports` 删掉 `./prometheus`、`./kubernetes`、`./loki`、`./mqtt`、`./ceph`、`./env`。不留兼容转发，否则 agent 会继续往旧路径写
   - 依赖加上 `@repo/config` 和五个新包；去掉已经随 client 搬走的 `@kubernetes/client-node`、`ws`、`mqtt`、`@t3-oss/env-nextjs`、`@types/ws`（先 `git grep` 确认 services 里没有其他使用者）
   - 业务域里的相对 import 改为包名：`../env` → `@repo/config`，`../prometheus` → `@repo/prometheus`，依此类推（约 35 行）
   - 根 `index.ts` 删掉 `export * as kubernetes`、`export * as prometheus` 两行（根入口目前唯一的调用方只用了 `Query` 类型）
4. 外部调用方（17 行、13 个文件）：
   - admin：`@repo/services/prometheus` → `@repo/prometheus`，`/loki` → `@repo/loki`，`/env` → `@repo/config`；admin 的 package.json 声明这三个依赖
   - mqtt-producer：`@repo/services/mqtt` → `@repo/mqtt`；mqtt-subscriber：`/mqtt` → `@repo/mqtt`，`/loki` → `@repo/loki`（它把 MQTT 消息转推到 Loki）。两者改为声明这些包，不再依赖 `@repo/services`
   - admin 直连 prometheus、loki 属于已知违规，2d 用 baseline 锁住，后续由 cyclops 域转出需要的类型和函数
5. mq 改名：`git mv packages/mq packages/queue`，包名改成 `@repo/queue`；改 `packages/services/cyclops/mq.ts`、`packages/services/task/service.ts`、services 的 package.json 三处引用，以及 README、`packages/redis/index.ts` 注释里的 `packages/mq`。BullMQ 的队列名（`BULL_QUEUE_NAME`，默认 `cyclops`）不变，线上队列不受影响
6. 文档里指向 `packages/services/{prometheus,kubernetes,loki,mqtt,ceph,env.ts}` 的路径统一替换为 `packages/<name>`

- **import 影响**：外部 17 行，services 内部约 35 行，client 之间约 10 行。全部由 `tsc` 报错驱动，不手工数
- **Docker 影响**：没有 Dockerfile 引用这些目录。runner、mqtt-* 用 tsup 把新包一起打进 `dist`；admin 的 standalone 由 Next 追踪
- **release-please 影响**：无（新包都是 `private`，不是发版组件）
- **验证**：通用清单 + `pnpm ls -r --depth -1` 能看到 6 个新包和改名后的 `@repo/queue` + 2a 的 standalone 构建和 `/health` 冒烟测试 + runner、mqtt-* 的 `tsup` 产物能跑起来 + `git grep -nE "@repo/services/(prometheus|kubernetes|loki|mqtt|ceph|env)|@repo/mq|packages/mq"` 结果为空（CHANGELOG 除外）
- **回滚**：revert

---

### 阶段 2c：业务层 `packages/services` → `services/`

此时 `packages/services` 里只剩业务域，整目录搬走即可，没有嵌套包。

1. `git mv packages/services services`
2. `pnpm-workspace.yaml`：去掉 `packages/services/*`，加上 `services`
3. `services/package.json` 的 `exports` 键和指向都不变（都是相对路径）。**调用方 import 一处都不用改**
4. `services/tsconfig.json` 的 `extends` 用的是包名，不受目录层级影响，不用改
5. 文档里指向 `packages/services/...` 的路径和相对链接统一替换（`docs/engineering/**`、`docs/prd/features/*`），用 `sed` 机械替换后人工过一遍
6. `scripts/setup-env.sh` 里的 `packages/services`、`packages/services/scripts` 改为新路径；`AGENTS.md`、`justfile` 随目录一起搬过来，内容里的路径同步改

- **import 影响**：0 处
- **Docker 影响**：没有 Dockerfile 直接引用 services 目录
- **release-please 影响**：无（`@repo/services` 不是发版组件）
- **验证**：通用清单 + 2a 的 standalone 构建和 `/health` 冒烟测试 + `git grep -n "packages/services"` 结果为空（CHANGELOG 除外）+ `turbo ls` 能列出 `@repo/services`
- **回滚**：revert

---

### 阶段 2d：依赖方向 lint

选 **dependency-cruiser**。按决策 8，删掉根 `package.json` 里的 `turbo boundaries` 脚本，只保留这一套规则。原因：基础设施拆成独立包后，包与包之间的边界 turbo boundaries 也能管，但 `@repo/services` 内部域与域之间的边界只有 dependency-cruiser 看得到。

规则（`.dependency-cruiser.cjs`）：

| 规则 | from | 不得依赖 |
|---|---|---|
| `packages-independent` | `packages/**` | `services/**`、`apps/**` |
| `services-no-apps` | `services/**` | `apps/**` |
| `domain-via-index` | `services/<A>/**` | `services/<B>/` 下除 `index.ts` 以外的文件 |
| `apps-no-data-layer` | `apps/**` | `packages/{db,redis,queue}/**` |
| `apps-no-clients` | `apps/**`（例外：mqtt-producer 可以用 `packages/mqtt`，mqtt-subscriber 可以用 `packages/{mqtt,loki}`。它们本身就是 MQTT 桥，没有业务逻辑） | `packages/{prometheus,loki,kubernetes,ceph,mqtt}/**` |
| `no-circular` | 全部 | 循环依赖 |

apps 可以直接用 `@repo/config`、`lib`、`ui`、`next-*`。

先用 `depcruise --output-type baseline` 生成 `.dependency-cruiser-known-violations.json`，锁住现有违规。CI 和 `just check` 跑 `depcruise --ignore-known`：新违规直接报错，旧违规逐步清掉。届时的已知违规：

- `cyclops ↔ task` 循环
- `container → cyclops/*`、`task → cyclops/*` 绕过 `index.ts`
- admin → `@repo/prometheus`（10 处）、`@repo/loki`（1 处，日志 SSE）。推荐由 cyclops 域转出需要的类型和函数

admin → db、redis 已在 2a 清掉，不进 baseline。

1. 加入 dependency-cruiser 依赖、配置文件、baseline，以及根脚本 `lint:deps`。配置里必须打开两项，否则规则会漏判：
   - `enhancedResolveOptions.exportsFields: ["exports"]` 加上对应的 `conditionNames`，这样 `@repo/services/cyclops` 这类子路径才会解析到真实文件
   - `tsPreCompilationDeps: true`：admin 引用 prometheus 的 10 处里有 8 处是 `import type`，dependency-cruiser 默认忽略类型依赖
2. `just check` 加上 `pnpm lint:deps`；CI 的 test job 在 Typecheck 后面加一步 `pnpm lint:deps`
3. 删除根 `package.json` 的 `boundaries` 脚本

- **CI 影响**：test job 多一步，耗时几秒
- **验证**：`pnpm lint:deps` 通过；故意在 `packages/lib` 里 import `@repo/services`、在 admin 里 import `@repo/redis`，lint 都应该报错
- **回滚**：revert，或者临时把 `just check` 里那一行注释掉

> 清理 baseline 里的违规（拆 cyclops↔task 循环等）**不在本阶段**。那是业务代码重构，每清一项单独开 PR。

---

### 阶段 2e：`scripts/` 归位 + 模板残留清理

1. 按 §2.1 映射把 `scripts/*` 搬进 `tools/{ci,dev,codegen,guild}/`、`infra/k8s/`
2. 更新引用：根 `package.json`（`postinstall`、`guild:*`、`password-rsa:generate`）、`.github/workflows/ci.yml:232`（fingerprint 脚本路径）、`docs/runbooks/ci.md` 或 `.github/workflows/ci.md`、README、`services/auth/role.ts` 头注释、`justfile`
3. `docker-compose*.yaml` 搬到 `infra/docker/`，改相对路径，`dev-services.sh` 加 `-f`
4. 删除 `scripts/{index,initialize,update,utils}.ts`、根 `tsup.config.ts`；根 `package.json` 的 `name` 改成 `cyclops`，删掉 `bin`、`files`，以及只给 next-forge CLI 用的 `@clack/prompts`、`commander` 依赖（先 `git grep` 确认没有其他使用者）
5. 删除 `fixtures/accounts`

- **CI 影响**：只有 `ci.yml` 里 fingerprint 脚本这一个路径
- **Docker / release-please 影响**：无
- **验证**：通用清单 + 全新 clone 后 `pnpm install`（会触发 postinstall）+ `just services-up` + `docker compose -f infra/docker/compose.aio.yaml config` + 本地跑一遍 `bash tools/ci/docker-image-fingerprint.sh`，确认输出和搬迁前一致
- **回滚**：revert

---

### 阶段 2f：`fixtures/sample-app-cluster` → `apps/sample-app-cluster`

1. `git mv`；`fixtures/` 至此清空，删除目录
2. 新建 `apps/sample-app-cluster/AGENTS.md`（内容见 §2.3）
3. `docker-bake.hcl` target `cluster`：`context = "apps/sample-app-cluster"`；镜像 cache ref（`harbor-sh.haivivi.cn/cyclops/cluster:cache`）不变
4. `tools/ci/docker-image-fingerprint.sh` 的 `cluster_sha` 输入路径改为新路径
5. release-please：config 和 manifest 的键改为 `apps/sample-app-cluster`（`package-name: cluster`，版本 `1.0.0` 原样带过去）；`release.yml:32,33,56,57` 的 outputs 键同步改
6. `docs/specs/...playbook...` 里指向 `fixtures/sample-app-cluster/README.md` 的链接同步改
7. 它没有 package.json，pnpm 和 turbo 会忽略它；biome 的 `files.includes` 是 `**/*`，原来在 `fixtures/` 下也在扫描范围内，搬迁前后没有区别

- **验证**：`pnpm ls -r --depth -1` 里不出现它；`docker buildx bake --print cluster`、本地 `docker buildx bake cluster`；release-please dry-run（`npx release-please release-pr --dry-run --repo-url=36node/cyclops ...`）确认组件识别正确，不会误发版
- **回滚**：revert。manifest 的键退回原路径，版本号随文件回到合并前；tag 仍是 `cluster-vX.Y.Z`，不受影响

---

### 阶段 3：文档归位（规范 §9-3）

1. 按 §2.2 搬迁，全部用 `git mv`
2. 新建 `docs/glossary.md`、`docs/architecture/overview.md`（从 README 抽出来）、`docs/adr/0001-monorepo-structure.md`。ADR-0001 要写清楚这几处偏离规范的地方，避免以后 agent 照着规范改回去：
   - 不设 `services/platform/` 层，基础设施和外部系统 client 都是 `packages/` 下的独立包（参考 haivivi-next）
   - `@repo/db` 在 `packages/` 里单独发版、出镜像
   - `@repo/services` 保持一个 package，用 dependency-cruiser 管域边界，而不是每个域一个包
   - sample-app-cluster 放 `apps/` 而不是 `infra/`
3. 重写 `docs/index.md`；删除 `docs/_sidebar.md`；README 精简
4. 各单元 `AGENTS.md` 补上“改 X 前先读 docs/architecture/Y”，比如 `services/AGENTS.md` 指向 `docs/architecture/application/deploy.md`
5. 新增 `tools/docs/check-links.ts`：扫描 `docs/**/*.md`、`**/AGENTS.md`、`README.md` 里的相对链接，检查目标是否存在；接入 `just check`

- **CI / Docker / release-please / import 影响**：无（链接检查在 CI 里随 `just check` 增加的那一步一起跑）
- **验证**：链接检查通过；`git grep -n "docs/prd\|docs/engineering"` 结果为空
- **回滚**：revert

---

### 阶段 4：`contracts/` + codegen（规范 §9-4）—— 暂不做

理由：仓库是纯 TS，没有第二种语言消费方。

**什么时候做**：一旦出现非 TS 的 MQTT 消费方，或者需要对外提供 OpenAPI，就先把 mqtt-producer / subscriber 的消息格式抽成 `contracts/events/*.json`（JSON Schema），再生成 TS 类型。

---

### 阶段 5：skills / MCP / 同步脚本（规范 §9-5）

1. `.agents/skills/` 正本，`.claude/skills -> ../.agents/skills` 软链。首批候选（从现有文档提炼）：
   - `db-schema-change`：改 prisma schema → `just gen` → `just db-push` → 检查 runner 和 aio 的 Dockerfile
   - `admin-feature`：admin 的 feature 目录约定 + services 分层
   - `release`：release-please 组件、镜像 tag、如何验证
2. `.mcp.json`：初始只放团队确认过的 server（待确认，候选 Figma、Postgres 只读）
3. `tools/ai/sync.sh`：幂等，负责建软链（各级 `CLAUDE.md`、`.claude/skills`），并从 `.mcp.json` 生成 `.codex/config.toml`；`just setup` 调用它
4. `just ai-check`：重新跑一遍 sync，然后 `git diff --exit-code`。接入 CI，保证正本和派生文件一致
5. `.claude/settings.json`：首批只加一个 hook（比如编辑后跑 biome format），并在 AGENTS.md 写明对应的 `just` 命令；AGENTS.md 里写“新建 worktree 后执行 `just setup`”

- **CI 影响**：多一步 `just ai-check`（CI 镜像需要装 just，或者直接调 `bash tools/ai/sync.sh`）
- **回滚**：revert

---

### 阶段 6：tokens / Code Connect / Figma MCP（规范 §9-6）—— 暂不做

理由：`packages/ui` 基于 shadcn，样式变量在 `packages/ui/styles`，目前没有对应的 Figma Variables 真源。

**什么时候做**：确定了设计稿真源之后，单独出 spec。

---

### 阶段 7：持续补充（规范 §9-7）

agent 反复犯同一个错时，补对应单元的 `AGENTS.md`、skill 或 ADR。其余 apps 单元（runner、aio、mqtt-*、playground）的 `AGENTS.md` 和 `justfile` 在这一阶段按需补。

---

### 可选阶段 8：CI 按受影响单元运行

当前 CI 跑全量。等 CI 迁移完成后，把 Typecheck 和 Test 改成 `turbo run typecheck test --affected`（turbo 2.x 支持基于 `GITHUB_BASE_REF` 计算受影响的包）。这比在 workflow 里写 `paths:` 过滤更不容易因为目录调整而失效。基础设施拆成独立包后，`--affected` 的粒度也更细。镜像侧已经有 fingerprint 机制，不用改。

## 4. 暂不做（以及原因）

| 项 | 原因 | 什么时候再考虑 |
|---|---|---|
| `@repo/services` 拆成每个域一个 package | 决策 1 已定整包。另外还有 `cyclops ↔ task` 循环；dependency-cruiser 已经能在单包内强制域边界 | 循环拆掉、某个域需要被单独复用的时候 |
| `@repo/config` 改成 haivivi-next 的 `config` 写法（`defineConfig` + `bootstrap.ts`），并把 `apps/admin/env.ts` 合进去 | admin 的 env 里有 admin 专属变量和读密钥文件的逻辑，合并要改调用方；2b 只做搬迁，不改内容 | 2b 合并之后单独开 PR |
| db、redis、queue、runner 改为从 `@repo/config` 读配置 | 它们现在直接读 `process.env`；db 还要单独出镜像，加依赖要连带检查 Dockerfile | 同上，和 config 改写一起做 |
| 域内文件按规范模板统一命名（`service.ts / repo.ts / types.ts / errors.ts / service.test.ts`） | 现有域里是 `client.ts`、`list.ts` 这类按功能命名，统一改名是大面积、纯机械的改动，和结构调整搅在一起不好审 | 清 baseline 的时候逐域整理 |
| 把 `cyclops/` 下的子域（application、glance、node、storage…）拆平成一级域 | 会改动 `@repo/services/cyclops` 的 26 处 import，而且和循环依赖纠缠在一起 | 清 baseline 的时候顺带做 |
| `docker-bake.hcl` 搬到 `infra/docker/` | 规范没有强制要求；bake-action 的 `files` 和 context 相对路径语义，在 CI 恢复前没法验证 | CI 稳定后 |
| 每个单元都铺 `AGENTS.md` + `justfile` | 规范 §9-7 说的是“犯错再补”，全铺只会产生空模板 | 阶段 7 |
| `go.work`、`pyproject.toml`、`Cargo.toml`、`firmware/`、`evals/`、`design/` | 没有对应语言或需求 | 出现需求时 |
| TS project references、tsgo | 目前类型检查耗时还能接受 | typecheck 成为瓶颈时 |
| 给 `packages/ui`、`next-table` 加 `exports`，彻底去掉 tsconfig 的 `@repo/*` 别名 | 要动 ui 内部 136 处自引用；收窄后的别名指向的目录不会再搬，没有搬迁风险 | 改造 ui 或者做阶段 6 的时候 |
| 修 CI runner 和 secrets | 不在本任务范围 | 另起任务 |

## 5. 决策

| # | 决策 | 结论 |
|---|---|---|
| 1 | `@repo/services` 是否拆包 | 整包，只放业务 |
| 2 | db 镜像 | 继续独立发版、出镜像；db 留在 `packages/db` |
| 3 | 是否设 `services/platform/` 层 | 不设；基础设施是 `packages/` 下的独立包，参考 haivivi-next |
| 4 | `fixtures/accounts` | 删除 |
| 5 | `docs/_sidebar.md` | 删除 |
| 6 | admin health 路由直连 `@repo/redis` | 挪到 services 的 `health` 域（阶段 2a） |
| 7 | CI 恢复前是否合并涉及镜像和发版的阶段 | 先合，靠本地 bake 和 release-please dry-run 验证 |
| 8 | `turbo boundaries` 脚本 | 删除，只保留 dependency-cruiser |
| 9 | `env.ts` 和外部系统 client | 方案 B：抽成 `@repo/config` 和五个 client 包（阶段 2b） |
| 10 | `packages/services` 是否搬到顶层 `services/` | 搬（阶段 2c） |
| 11 | `fixtures/sample-app-cluster` 放哪 | `apps/sample-app-cluster`（阶段 2f） |
| 12 | `packages/mq` 是否改名 | 改为 `packages/queue`、`@repo/queue`（阶段 2b） |
