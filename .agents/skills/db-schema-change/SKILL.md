---
name: db-schema-change
description: 修改 Cyclops 的 Prisma 数据库 schema（packages/db/prisma/schema.prisma）时使用：加表、加字段、改枚举、改索引，以及随之要更新的 services 代码、镜像和发版。
---

# 修改数据库 schema

数据库 schema 只有一份：`packages/db/prisma/schema.prisma`。没有 migration 文件，本地和 CI 用 `prisma db push` 同步；集群部署和 docker compose 部署用 admin 镜像里的 `schema-push.mjs`，它直接调 Prisma 的 schema engine，效果和 `prisma db push` 一样。

## 步骤

1. 改 `packages/db/prisma/schema.prisma`。
2. `just gen`：重新生成 Prisma Client 到 `packages/db/generated/`（生成产物，不要手改，也不要提交手改的结果）。
3. `just services-up`（如果本地 Postgres 没起），然后 `just db-push` 同步到本地库。
4. 改调用方：数据访问只在 `services/` 里写，apps 不直接 import `@repo/db`。新加的枚举如果 apps 要用，从对应业务域的 `index.ts` 转出（参考 `services/deploy/index.ts`）。
5. `just check`。连数据库的 `*.integration.test.ts` 需要第 3 步的本地库。

## 会受影响的地方

- **admin 镜像**：`apps/admin/Dockerfile` 把 schema、schema engine 二进制和 `packages/db/schema-push.mjs` 放在镜像的 `/app/db`，不带 Prisma CLI。控制端 chart 的 initContainer 和 docker compose 部署里的 `db-push` 服务（`docs/runbooks/docker.md`）都用同一个镜像在 `/app/db` 跑 `node schema-push.mjs`，所以 schema 随 admin 一起发版。没有单独的 db 镜像。
- **镜像指纹**：admin 的指纹包含 `packages/db/prisma`、`schema-push.mjs` 和 `package.json`（`tools/ci/docker-image-fingerprint.sh`），改 schema 会让 PR 重新构建 admin 镜像。
- **破坏性变更**（删字段、改类型、加非空无默认值字段）：同步时可能丢数据或失败（部署时 initContainer 会拒绝执行并失败）。先在 PR 里说明，必要时分两步：先加可空字段、回填数据，再收紧约束。

## 提交

- `packages/db` 不是 release-please 组件：只改它的提交（哪怕是 `feat(db)`）不会让 admin 发版，新 schema 也就不会进正式镜像。schema 变更要和 `apps/admin` 下的改动放在同一个 `feat(admin): ...` / `fix(admin): ...` 提交里；admin 侧没有对应改动时，也要在 `apps/admin` 下有一处真实改动（比如用到新字段的代码）。
- 不要用 `chore` 掩盖 schema 变更。
