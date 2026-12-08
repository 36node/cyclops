# 数据库迁移与现有库 baseline

发布默认采用 `prisma migrate deploy` 语义，精简镜像通过同版本 schema engine 的 applyMigrations 接口执行，不需要完整 CLI。web Pod 的 `db-migrate` initContainer 使用同版本 admin 镜像，在 `/app/db` 运行：

```sh
node migrate-deploy.mjs
```

## Helm 配置

```yaml
web:
  migration:
    mode: migrate-deploy  # 默认，执行 SQL migrations
    # mode: db-push       # 显式选择：直接同步 Prisma schema
```

`migrate-deploy` 使用 `db-migrate` initContainer；`db-push` 使用 `db-push` initContainer 和原 `schema-push.mjs`，不强制接受数据丢失。非法 mode 会使 Helm 渲染失败。切换模式不会自动建立或修正迁移历史；使用 db-push 后改回 migrate-deploy，必须核对实际 schema 与历史一致，不能盲目 resolve。

UAT 和 prod 使用 migrate-deploy。baseline 只做一次，不由 Helm 自动执行。

## 空库

直接部署 chart；或在本地提供 DATABASE_URL 后运行 `pnpm db:migrate`。0_init 会创建完整 schema，后续只应用未执行的 migration。

## 从 db push 管理的现有库升级

baseline 必须在升级到新镜像前完成。此流程只建立迁移历史，不部署新应用、不修改业务数据。

已有本地开发库同样需要 baseline；`just services-up` 现在执行 migrations，遇到未建迁移历史的非空库会停止。保留数据时按下述流程处理，不要为启动开发环境直接 reset。

1. 明确集群 context、namespace、数据库名，确认没有并行 schema 变更；记录业务表行数与关键数据校验值。
2. 创建完整备份（包括数据），保存到权限受限的存储，并在隔离 PostgreSQL 恢复副本验证可用。不要只备份 schema，不要把备份提交到 Git。
3. 在恢复副本执行本节命令，确认 schema 一致、迁移成功，前后业务数据一致。
4. 使用同一提交的代码和 migration，在目标库执行显式 baseline。DATABASE_URL 通过安全的运行环境提供，不打印、不放到命令历史或文档。

```sh
pnpm --filter @repo/db migrate:baseline
pnpm --filter @repo/db exec prisma migrate status
pnpm db:migrate
```

`migrate:baseline` 先比较目标库与 `packages/db/baseline/schema.prisma`。只有无差异才执行 `prisma migrate resolve --applied 0_init`；diff 退出 2 表示 schema 不一致，必须停止并单独分析差异，不能把旧库硬标记为已迁移。它不是日常部署命令，不应重复执行或放进 initContainer。

5. 验证 `_prisma_migrations` 中 0_init 的 checksum 与仓库 SQL SHA-256 一致、finished_at 有值、rolled_back_at 为空；再次 deploy 应无待执行迁移。核对业务表结构和数据，之后才能升级应用。

baseline 工具需在安装了仓库依赖的运维环境运行；精简运行镜像不包含 Prisma CLI 或 baseline 工具。UAT 是 `z-aliyun-stage/cyclops-uat-next` 的 `cyclops` 数据库，prod 是 `z-aliyun-prod/cyclops` 的 `cyclops` 数据库。更早版本若还含 Task 等旧表或缺少新索引，必须先做独立的数据保留迁移；本基线工具不会删除这些表或补建后直接跳过验证。

## 后续 schema 变更

```sh
pnpm --filter @repo/db exec prisma migrate dev --name <变更名> --create-only
# 审查 prisma/migrations/<变更名>/migration.sql 后，在本地执行
just db-migrate
just gen
just check
```

将 schema、migration.sql、migration_lock.toml 一起提交。migrate dev 只用于可重建的本地开发库，不连接 UAT 或 prod。已执行过的 migration 与 baseline 快照不可修改；新增 migration 描述后续变更。

`migrate deploy` 不自动检查 drift，也不会像 db push 那样要求确认破坏性 SQL。因此必须审查 SQL、备份、验证恢复和保留数据；不要用 reset/force/accept-data-loss 修复生产升级失败。

## 失败与回滚

查看 `kubectl --context <context> -n <namespace> logs <pod> -c db-migrate`，保留失败记录后检查 migration 状态。先判断事务是否回滚、是否发生部分应用，修正或补全 SQL；只有确认实际状态后才使用 `migrate resolve --rolled-back/--applied`。不得为了启动应用而盲目标记完成。

Helm 回滚不会撤销已执行的数据库 SQL。优先通过兼容旧应用的前向修复解决，必要时按已验证的备份恢复方案操作；恢复数据库是单独的维护动作。
