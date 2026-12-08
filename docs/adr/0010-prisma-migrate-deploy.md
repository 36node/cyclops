# ADR-0010：用 Prisma Migrate 管理数据库升级

- 状态：已采纳（2026-12-08）
- 调整：[ADR-0007](./0007-release-artifacts.md) 中通过 schema engine 直接同步 schema 的方案。

## 决策

默认采用 `prisma migrate deploy` 语义：数据库结构变更以提交的 SQL migration 为准。本地和 CI 执行官方 CLI；精简镜像调用同版本 schema engine 的 applyMigrations RPC（官方 migrate deploy 底层使用同一接口），不再默认调用 schemaPush。

admin 镜像的 `/app/db` 继续只包含锁定版本的 schema engine、schema、migrations 和小型 Node 入口，不引入完整 Prisma CLI。chart 的 `db-migrate` initContainer 使用同一镜像先执行迁移，成功后才启动 web。保留 Alpine、standalone、移除 sharp 等精简，不另建 DB 镜像。

`web.migration.mode` 可选 `migrate-deploy`（默认）或 `db-push`。后者调用原 schemaPush 脚本，不传 accept-data-loss，供明确需要直接 schema 同步的环境使用；不会自动更新 migration 历史。UAT 和 prod 使用默认模式。非法值渲染时报错。

## 首次迁移与数据保护

- `prisma/migrations/0_init/migration.sql` 描述切换前的完整 schema；空库实际执行它。
- `baseline/schema.prisma` 是相同状态的不可变快照。现有数据库在备份并验证可恢复后，运行显式的 `migrate:baseline`：先用 diff 校验 schema 一致，再执行 `migrate resolve --applied 0_init`，只记录迁移历史，不执行建表 SQL。
- schema 不一致则停止；不自动 reset、drop、接受数据丢失或猜测已经执行了哪些迁移。部署路径绝不自动 baseline。
- 原始业务表不变；此次转换仅新增 `_prisma_migrations` 元数据。已应用的 migration 和 baseline 快照不得再编辑。
- 迁移失败时 initContainer 失败，应用不会继续启动。现有数据保护依赖备份、SQL 审查和升级回归；`migrate deploy` 本身不会阻止有意写入 SQL 的 DROP/DELETE，也不检查 schema drift。

## 开发与验证

开发者用 `migrate dev --create-only` 生成 SQL，审查后在本地测试；生产只执行 deploy。重命名采用保留数据的 ALTER，复杂变更采用先扩展再收缩。禁止在共享数据库执行 migrate dev/reset 或 db push。

CI 与官方 CLI 对照验证：空库迁移与当前 schema 一致；已有数据 baseline 后 deploy 幂等且数据保持；schema 漂移时 baseline 拒绝；失败迁移阻断和并发 advisory lock 生效；显式 db-push 路径仍与 schema 一致。升级旧库前还要在备份恢复副本验证全部业务表，而不只依靠 CI 样本。

操作流程见 [数据库迁移](../runbooks/database-migrations.md)。
