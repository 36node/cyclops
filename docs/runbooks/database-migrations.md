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

UAT 和生产用 migrate-deploy；PR 预览（`.cyclops/pr/values.yaml`）用 db-push：PR 里的 schema 还在改，预览库不需要迁移历史。

## 空库

直接部署 chart；或在本地提供 DATABASE_URL 后运行 `pnpm db:migrate`。0_init 会创建完整 schema，后续只应用未执行的 migration。

## 从 db push 管理的现有库升级

admin 2.0.1 及更早的版本用 db push 同步 schema，库里没有 `_prisma_migrations`。升级到用 migrations 的版本时，`migrate-deploy.mjs` 会先把库和 `baseline/schema.prisma`（0_init 的快照，随镜像打包）比较：

- **完全一致**（2.0.1 的库就是这样）：把 0_init 记成已应用，不执行它的 SQL，再照常应用后续 migration。日志里会有一行「已把 0_init 记成已应用（baseline）」。业务表不变，只多一张 `_prisma_migrations`。
- **不一致**：打印从库到 0_init 的差异后退出，不做任何改动；新 Pod 停在 initContainer，旧 Pod 继续服务（docker compose 是 `db-migrate` 以失败退出，web 不会启动）。

升级前照常备份（包括数据），保存到权限受限的地方，不要提交到 Git。chart 和 docker compose 都不用额外操作，按[控制端](./control-plane.md)或 [Docker Compose](./docker.md) 的升级步骤走即可。本地开发库由 `just services-up` 同样处理。

### 不一致时

先看差异是怎么来的：

- **比 2.0.1 更老的库**（比如还有 `Task`、`TaskLog` 表，或缺 `App` 的唯一约束）：先升到 admin 2.0.1，按当时的手册把库追平，再升级。
- **用 `web.migration.mode=db-push` 部署过、schema 比 0_init 新的库**：不能直接切回 migrate-deploy。确认库和某个版本的 schema 一致后，用 `prisma migrate resolve --applied` 逐个标记已经体现在库里的 migration，再切回。
- **手工改过的库**：按差异补回或撤销手工改动，直到和 0_init 一致。

不要为了让部署通过而 reset 库、强制接受数据丢失，或者把 migration 硬标记成已应用。

### 显式 baseline（可选）

想在升级前单独建立迁移历史（比如先在恢复副本上演练），在装好仓库依赖的环境里执行。DATABASE_URL 通过安全的运行环境提供，不打印、不写进命令历史或文档：

```sh
pnpm --filter @repo/db migrate:baseline
pnpm --filter @repo/db exec prisma migrate status
```

`migrate:baseline` 和自动 baseline 的判断一样：库和 `packages/db/baseline/schema.prisma` 无差异才执行 `prisma migrate resolve --applied 0_init`；diff 退出 2 表示不一致，按上一节处理。完成后 `_prisma_migrations` 里 0_init 的 checksum 应等于仓库 SQL 的 SHA-256，`finished_at` 有值、`rolled_back_at` 为空，再次 deploy 应没有待执行的 migration。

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

## 退役旧仓库凭证字段

`retire_legacy_registry_migration` 删除 `ClusterNamespace.registry_migration_pending` 和 `NamespaceSecret.username`。升级前备份数据库，停用仍查询旧列的控制端。先核对下列数量。存在旧登记时 SQL 会整体中止，保留原记录，需核对并归档后再升级。账号凭证 `RegistryCredential`、应用 Secret 和共享 Secret 登记保留。

```sql
SELECT count(*) FROM "NamespaceSecret" WHERE kind = 'registry' OR username IS NOT NULL;
```

只有过去被拦截的命名空间会清除相关错误。有应用的保留版本差异，让后台重试。没有应用的将重试进度对齐到当前版本，避免首次心跳创建命名空间或改写集群凭证。对这类空登记，版本相等仅表示没有待重试任务。之后修改账号凭证、变更归属或部署应用仍会自动同步。回退旧控制端前需要恢复兼容的数据库结构。

## 退役旧部署结构

`retire_legacy_deploy_schema` 删除空的 `AppToken` 表、旧仓库绑定字段 `App.repository` 和 `App.blocked_deploy`，以及废弃的 `ClusterNamespace.kind` 和 `NamespaceKind`。发布、部署、日志和审计表保留。版本记录中的部署来源以及历史 Compose 数据也保留。

在目标库执行之前，确认旧应用令牌已吊销并完成备份。SQL 会在发现存量应用令牌时中止整个事务。旧版 Prisma Client 仍可能在查询应用或命名空间时选择已删除的列。安排维护窗口，在执行迁移前停止仍使用旧 schema 的服务，迁移后启动使用新 schema 的版本。需要恢复旧镜像时，先恢复兼容的数据库结构。

`retire_legacy_target_config` 退役旧应用页专用的变量覆盖表 `TargetConfig`。新版应用的 Helm 配置保存在 `App.values` 和 `Release` 中。共享的部署、执行日志、目标状态、Secret 登记和审计数据保持原样。

升级前先备份，停止仍读写旧表的控制端，再检查 `SELECT count(*) FROM "TargetConfig";`。若有记录，先核对每个目标，把仍需生效的配置迁入对应应用的 Helm values，归档并核实后再清理旧记录。迁移在同一个事务内锁表、检查并删除空表，发现记录便中止。旧版控制端仍会查询这张表，回退镜像前须恢复兼容结构。PR 预览使用 db-push，保留默认的数据丢失保护。

## 失败与回滚

查看 `kubectl --context <context> -n <namespace> logs <pod> -c db-migrate`，保留失败记录后检查 migration 状态。先判断事务是否回滚、是否发生部分应用，修正或补全 SQL；只有确认实际状态后才使用 `migrate resolve --rolled-back/--applied`。不得为了启动应用而盲目标记完成。

Helm 回滚不会撤销已执行的数据库 SQL。优先通过兼容旧应用的前向修复解决，必要时按已验证的备份恢复方案操作；恢复数据库是单独的维护动作。
