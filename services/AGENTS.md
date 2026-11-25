# @repo/services

业务层：业务函数与数据访问，给 apps 调用。不处理 auth 会话、页面状态、i18n，这些留在 apps。

## 结构

- 业务域：`auth/`、`container/`、`cyclops/`（下有 alert、application、application-hook、config-audit、glance、node、storage）、`task/`、`tools/`、`deploy/`（声明式部署：环境、版本、部署，经 MQTT 与各环境的 agent 通信，见 ADR-0002）
- `health/`：汇总 db、redis 的健康检查
- 本包位于仓库顶层 `services/`，包名仍是 `@repo/services`。外部系统 client 和环境变量都在 `packages/` 下：`@repo/prometheus`、`@repo/kubernetes`、`@repo/loki`、`@repo/ceph`、`@repo/config`
- `scripts/`：seed / reset 脚本，用 `pnpm --filter @repo/services <脚本名>` 运行

## 规则

- 对外入口只有 `package.json` 的 `exports`。新增给 apps 用的函数，从对应域的 `index.ts` 导出。
- 域之间只通过对方的 `index.ts` 调用，不要 import 别的域的内部文件；不要引入循环依赖。`task` 是通用的任务层，不依赖 `cyclops`、`container` 等业务域，由它们调用 `task`。
- 环境变量只从 `@repo/config` 读，新代码不直接读 `process.env`；新增变量写进 `packages/config/env.ts`，同时更新根目录 `.env.example` 和 `packages/config/README.md`。
- 外部系统只经由对应的 client 包访问，业务域里不要直接 `fetch` Prometheus / Loki / Kubernetes。
- 错误：业务错误定义成具名的 `Error` 子类，放在域内的 `errors.ts`（如 `cyclops/application/errors.ts`），由 apps 转成用户可见的提示；不要返回 `null` 吞掉错误。
- 测试和代码放在同一目录，命名 `*.test.ts`（vitest）；连真实数据库的测试命名 `*.integration.test.ts`，跑之前要先 `just services-up` 和 `just db-push`。

## 改之前先读

- 应用部署、runner 任务：`docs/architecture/application/deploy.md`、`deploy-logs.md`
- Web hook、CI runner API：`docs/architecture/application/web-hook.md`、`ci-runner-api.md`
- 节点、存储、概览监控：`docs/architecture/monitoring/*/promql-mapping.md`
- 容器仓库（Harbor）：`docs/architecture/resources/container/`
- 应用的领域模型和不变量（配置与部署态分离、并发约束等）：`docs/specs/current/application/product-domain-model/index.md`
- 术语：`docs/glossary.md`

## 命令

在本目录：`just check`（biome + typecheck + test），`just test`。
