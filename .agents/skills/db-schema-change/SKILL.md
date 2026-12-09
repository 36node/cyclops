---
name: db-schema-change
description: 修改 Cyclops 的 Prisma 数据库 schema（packages/db/prisma/schema.prisma）时使用：加表、加字段、改枚举、改索引，以及随之要更新的 services 代码、镜像和发版。
---

# 修改数据库 schema

数据库 schema 只有一份：`packages/db/prisma/schema.prisma`。SQL 历史在 `prisma/migrations/`。本地、CI 和 admin 镜像都用 `packages/db/migrate-deploy.mjs` 执行 migrations（调用同版本 schema engine 的 applyMigrations，和 `prisma migrate deploy` 语义相同）；db push 出来、和 0_init 一致的旧库会被它自动 baseline，见 `docs/runbooks/database-migrations.md`。PR 预览用 db-push。

## 步骤

1. 改 `packages/db/prisma/schema.prisma`，用本地库的 `prisma migrate dev --create-only --name <name>` 生成 SQL 并审查数据保留。
2. `just gen`：重新生成 Prisma Client 到 `packages/db/generated/`（生成产物，不要手改，也不要提交手改的结果）。
3. `just services-up`（如果本地 Postgres 没起），然后 `just db-migrate` 同步到本地库。
4. 改调用方：数据访问只在 `services/` 里写，apps 不直接 import `@repo/db`。新加的枚举如果 apps 要用，从对应业务域的 `index.ts` 转出（参考 `services/deploy/index.ts`）。
5. `just check`。连数据库的 `*.integration.test.ts` 需要第 3 步的本地库。

## 会受影响的地方

- **admin 镜像**：`/app/db` 包含 schema engine、migrations 和轻量入口，不包含完整 CLI；chart 的 db-migrate initContainer 和 docker compose 执行 `node migrate-deploy.mjs`。
- **镜像指纹**：包含 migrations、baseline 快照、脚本和 Prisma 版本。升级 Prisma 后跑 `tools/ci/check-migrations.mjs`。
- **基线**：baseline 快照和已经应用的 SQL 不可改。部署时只自动 baseline 和快照完全一致的库，其他情况一律停下，不能硬 resolve。共享库禁止 migrate dev/reset/db push。
- **破坏性变更**（删字段、改类型、加非空无默认值字段）：同步时可能丢数据或失败（migrate deploy 会执行已提交 SQL，不会自动阻止破坏性操作）。先在 PR 里说明，必要时分两步：先加可空字段、回填数据，再收紧约束。

## 提交

- `packages/db` 不是 release-please 组件：只改它的提交（哪怕是 `feat(db)`）不会让 admin 发版，新 schema 也就不会进正式镜像。schema 变更要和 `apps/admin` 下的改动放在同一个 `feat(admin): ...` / `fix(admin): ...` 提交里；admin 侧没有对应改动时，也要在 `apps/admin` 下有一处真实改动（比如用到新字段的代码）。
- 不要用 `chore` 掩盖 schema 变更。
