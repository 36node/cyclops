# ADR-0010：用 Prisma Migrate 管理数据库升级

- 状态：已采纳（2026-12-08）；2026-12-09 调整：部署时自动 baseline 和 0_init 一致的库，PR 预览改用 db-push（见下文「2026-12-09 的调整」）
- 调整：[ADR-0007](./0007-release-artifacts.md) 中通过 schema engine 直接同步 schema 的方案。

## 决策

默认采用 `prisma migrate deploy` 语义：数据库结构变更以提交的 SQL migration 为准。本地和 CI 执行官方 CLI；精简镜像调用同版本 schema engine 的 applyMigrations RPC（官方 migrate deploy 底层使用同一接口），不再默认调用 schemaPush。

admin 镜像的 `/app/db` 继续只包含锁定版本的 schema engine、schema、migrations 和小型 Node 入口，不引入完整 Prisma CLI。chart 的 `db-migrate` initContainer 使用同一镜像先执行迁移，成功后才启动 web。保留 Alpine、standalone、移除 sharp 等精简，不另建 DB 镜像。

`web.migration.mode` 可选 `migrate-deploy`（默认）或 `db-push`。后者调用原 schemaPush 脚本，不传 accept-data-loss，供明确需要直接 schema 同步的环境使用；不会自动更新 migration 历史。UAT 和 prod 使用默认模式；PR 预览（`.cyclops/envs/preview.yaml`）用 db-push。非法值渲染时报错。

## 首次迁移与数据保护

- `prisma/migrations/0_init/migration.sql` 描述切换前的完整 schema；空库实际执行它。
- `baseline/schema.prisma` 是相同状态的不可变快照，随镜像打包在 `/app/db/baseline`。
- `migrate-deploy.mjs` 遇到没有迁移历史的非空库时，先把库和快照比较：完全一致才把 0_init 记成已应用（`markMigrationApplied`，不执行建表 SQL），再照常应用后续 migration。
- `migrate:baseline` 保留为显式工具（先 diff，再 `migrate resolve --applied 0_init`），用于在恢复副本上演练，或在升级前单独建立历史。
- schema 不一致则停止并打印差异；不自动 reset、drop、接受数据丢失或猜测已经执行了哪些迁移。
- 原始业务表不变；此次转换仅新增 `_prisma_migrations` 元数据。已应用的 migration 和 baseline 快照不得再编辑。
- 迁移失败时 initContainer 失败，应用不会继续启动。现有数据保护依赖备份、SQL 审查和升级回归；`migrate deploy` 本身不会阻止有意写入 SQL 的 DROP/DELETE，也不检查 schema drift。

## 开发与验证

开发者用 `migrate dev --create-only` 生成 SQL，审查后在本地测试；生产只执行 deploy。重命名采用保留数据的 ALTER，复杂变更采用先扩展再收缩。禁止在共享数据库执行 migrate dev/reset 或 db push。

CI 与官方 CLI 对照验证：空库迁移与当前 schema 一致；和快照一致的旧库由 deploy 自动 baseline、数据保持、checksum 与 CLI 一致，有后续 migration 时只跳过 0_init；schema 漂移时 deploy 和 baseline 工具都拒绝且不建迁移历史；失败迁移阻断和并发 advisory lock 生效；显式 db-push 路径仍与 schema 一致。升级旧库前还要在备份恢复副本验证全部业务表，而不只依靠 CI 样本。

## 2026-12-09 的调整

最初的决定是部署路径绝不自动 baseline、PR 预览也走 migrate-deploy。合并后发现两个问题：

- **已有 2.0.x 的用户升级会卡住。** docker compose 和 chart 用户的库都是 db push 出来的，升级后 `db-migrate` 报 P3005；镜像里没有 Prisma CLI，显式 baseline 要先 clone 仓库、装依赖才能跑。本地开发库（`just services-up`）也一样。
- **PR 里的 schema 还在改。** migration 没写或写到一半时，预览部署照样成功，但应用跑在旧表结构上。

所以改为：

- 部署时自动 baseline，但只认 0_init 快照：push 时代结束时的 schema 就是 0_init，库和它完全一致时，执行 0_init 的 SQL 必然失败，记成已应用是唯一合理的结果，不存在「猜测执行过哪些迁移」。和快照不一致（更老的版本、手工改过的库、db-push 模式下跑到更新 schema 的库）仍然停下，不做改动。
- 多个副本同时 baseline 时，`markMigrationApplied` 返回 P3008（已记过）按成功处理；之后的 applyMigrations 有 advisory lock。
- PR 预览用 db-push：预览库随 PR 存在，不需要迁移历史；migration 和 schema 是否一致由 CI 的 `check-migrations.mjs` 把关。

操作流程见 [数据库迁移](../runbooks/database-migrations.md)。
