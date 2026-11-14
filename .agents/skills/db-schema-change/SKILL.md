---
name: db-schema-change
description: 修改 Cyclops 的 Prisma 数据库 schema（packages/db/prisma/schema.prisma）时使用：加表、加字段、改枚举、改索引，以及随之要更新的 services 代码、镜像和发版。
---

# 修改数据库 schema

数据库 schema 只有一份：`packages/db/prisma/schema.prisma`。没有 migration 文件，本地、CI、aio 都用 `prisma db push` 同步。

## 步骤

1. 改 `packages/db/prisma/schema.prisma`。
2. `just gen`：重新生成 Prisma Client 到 `packages/db/generated/`（生成产物，不要手改，也不要提交手改的结果）。
3. `just services-up`（如果本地 Postgres 没起），然后 `just db-push` 同步到本地库。
4. 改调用方：数据访问只在 `services/` 里写，apps 不直接 import `@repo/db`。新加的枚举如果 apps 要用，从对应业务域的 `index.ts` 转出（参考 `services/task/index.ts` 转出 `TaskType`、`TaskStatus`）。
5. `just check`。连数据库的 `*.integration.test.ts` 需要第 3 步的本地库。

## 会受影响的地方

- **runner 镜像**：`apps/runner/Dockerfile` 直接 COPY `packages/db/generated`，schema 变了 runner 要重新构建。
- **aio 镜像**：`apps/aio/Dockerfile` COPY 整个 `packages/db`，容器启动时 `docker-entrypoint.sh` 跑 `prisma db push`。
- **db 镜像**：`packages/db/Dockerfile` 用于在 CI / K8s Job 里同步 schema，`packages/db` 是 release-please 组件（tag `db-vX.Y.Z`）。
- **破坏性变更**（删字段、改类型、加非空无默认值字段）：`db push` 可能丢数据或失败。先在 PR 里说明，必要时分两步：先加可空字段、回填数据，再收紧约束。

## 提交

- 提交信息用 `feat(db): ...` 或 `fix(db): ...`，会触发 db 组件发版；同时改了 services、admin 时，按影响面写在同一个提交或拆开提交都可以，但不要用 `chore` 掩盖 schema 变更。
