# packages/

内部共享包。都是 `private: true`，通过 pnpm workspace 链接使用，不发布到 npm。例外：`db` 是 release-please 组件，单独构建 `db` 镜像。

## 规则

- 不得依赖 `apps/`。除 `services` 本身外，不得依赖 `@repo/services`：底层包要能脱离业务单独使用。
- 对外只通过 `package.json` 的 `exports` 暴露入口。新增子路径要写进 `exports`，不要让调用方靠 tsconfig 的 `@repo/*` 别名摸到内部文件。
- 用到的依赖（包括 `@repo/*`）必须写进本包的 `package.json`。
- 改了导出的名字或签名，要在同一个 PR 里改掉所有调用方（`git grep "@repo/<name>"`），`just check` 通过后再提交。
- 新接入一个外部系统时，client 不要塞进 `services/`，在 `packages/` 下新建一个独立包，配置从 `@repo/config` 读。

## 各包

| 包 | 说明 | 注意 |
|---|---|---|
| `services` | 业务层，见 `services/AGENTS.md` | — |
| `config` | 环境变量（t3 env + Zod），导出 `env` | 新增变量同时更新根目录 `.env.example` 和本包 README |
| `prometheus`、`loki`、`kubernetes`、`ceph`、`mqtt` | 外部系统 client，没有业务含义 | `kubernetes`、`ceph` 依赖 `prometheus` |
| `db` | Prisma schema 与 client | 改 `prisma/schema.prisma` 后跑 `just gen`、`just db-push`；`generated/` 不手改 |
| `redis` | 共享 ioredis 客户端 | 读 `REDIS_URL` |
| `queue` | BullMQ 队列封装 | 队列名 `BULL_QUEUE_NAME` 默认 `cyclops`，改名会影响线上队列 |
| `ui` | shadcn/ui 组件库 + Storybook | `components/shadcn/` 由 `pnpm bump-ui` 生成，不手改 |
| `lib`、`next-*`、`typescript-config` | 通用工具、Next 共享配置、tsconfig 预设 | — |
