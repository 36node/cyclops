# @repo/services

业务层：业务函数与数据访问，给 apps 调用。不处理 auth 会话、页面状态、i18n，这些留在 apps。

## 结构

- 业务域：`auth/`、`container/`、`cyclops/`（下有 application、application-hook、config-audit、glance、node、storage）、`task/`、`tools/`
- 外部系统 client：`prometheus/`、`kubernetes/`、`loki/`、`mqtt/`、`ceph/`。按重构计划阶段 2b 会抽成 `packages/` 下的独立包
- `env.ts`：本包的环境变量（t3 env + Zod）。阶段 2b 会抽成 `@repo/config`
- `scripts/`：seed / reset 脚本，用 `pnpm --filter @repo/services <脚本名>` 运行

## 规则

- 对外入口只有 `package.json` 的 `exports`。新增给 apps 用的函数，从对应域的 `index.ts` 导出。
- 域之间只通过对方的 `index.ts` 调用，不要 import 别的域的内部文件；不要新增循环依赖（`cyclops ↔ task` 是已知问题，不要扩大）。
- 环境变量只从 `env.ts` 读，新代码不直接读 `process.env`；新增变量同时更新 `env.ts`、根目录 `.env.example` 和本目录 `README.md`。
- 外部系统只经由对应的 client 目录访问，业务域里不要直接 `fetch` Prometheus / Loki / Kubernetes。
- 错误：业务错误定义成具名的 `Error` 子类，放在域内的 `errors.ts`（如 `cyclops/application/errors.ts`），由 apps 转成用户可见的提示；不要返回 `null` 吞掉错误。
- 测试和代码放在同一目录，命名 `*.test.ts`（vitest）；连真实数据库的测试命名 `*.integration.test.ts`，跑之前要先 `just services-up` 和 `just db-push`。

## 改之前先读

- 应用部署、runner 任务：`docs/engineering/application/deploy.md`、`deploy-logs.md`
- Web hook、CI runner API：`docs/engineering/application/web-hook.md`、`ci-runner-api.md`
- 节点、存储、概览监控：`docs/engineering/monitoring/*/promql-mapping.md`
- 容器仓库（Harbor）：`docs/engineering/resources/container/`

## 命令

在本目录：`just check`（biome + typecheck + test），`just test`。
