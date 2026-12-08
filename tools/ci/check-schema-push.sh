#!/usr/bin/env bash
# 核对 packages/db/schema-push.mjs 的结果和 Prisma CLI 一致。
#
# admin 镜像不带 Prisma CLI，用 schema-push.mjs 直接调 schema engine 同步 schema；那是 engine 的
# 内部接口，升级 prisma 时可能变。这里用 node_modules 里同一版本的 engine 在一个临时库上跑一遍脚本，
# 再用 `prisma migrate diff --exit-code` 确认库和 schema 没有差异。
#
# 用法：DATABASE_URL=postgresql://... tools/ci/check-schema-push.sh
# DATABASE_URL 只用来找到 Postgres：脚本在同一个服务器上建一个临时库，结束时删掉，不动 URL 里的那个库。
set -euo pipefail

: "${DATABASE_URL:?需要 DATABASE_URL（指向一个能建库的 Postgres）}"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB_DIR="$ROOT_DIR/packages/db"

# 找 prisma 自带的 schema engine（和 CLI 用的是同一个文件）
ENGINE="$(
  cd "$DB_DIR" && node -e '
    const { createRequire } = require("node:module");
    const { readdirSync } = require("node:fs");
    const path = require("node:path");
    const fromPrisma = createRequire(require.resolve("prisma/package.json"));
    const dir = path.dirname(fromPrisma.resolve("@prisma/engines/package.json"));
    const found = readdirSync(dir).filter((name) => name.startsWith("schema-engine-"));
    if (found.length !== 1) {
      throw new Error(`${dir} 下应该正好有一个 schema engine，实际是：${found.join(" ") || "没有"}`);
    }
    console.log(path.join(dir, found[0]));
  '
)"

TEMP_URL="$(
  node -e '
    const url = new URL(process.env.DATABASE_URL);
    url.pathname = `/schema_push_check_${process.pid}_${Date.now()}`;
    console.log(url.toString());
  '
)"

cleanup() {
  "$ENGINE" --datasource "{\"url\":\"$TEMP_URL\"}" cli drop-database >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "==> 用 schema-push.mjs 同步到临时库"
DATABASE_URL="$TEMP_URL" PRISMA_SCHEMA_ENGINE_BINARY="$ENGINE" node "$DB_DIR/schema-push.mjs"

echo "==> 用 Prisma CLI 核对临时库和 schema 有没有差异"
# --exit-code：没有差异退出 0，有差异退出 2
(cd "$DB_DIR" && DATABASE_URL="$TEMP_URL" pnpm -s exec prisma migrate diff \
  --from-config-datasource --to-schema prisma/schema.prisma --exit-code)

echo "==> 再跑一次，应该没有变更"
second="$(DATABASE_URL="$TEMP_URL" PRISMA_SCHEMA_ENGINE_BINARY="$ENGINE" node "$DB_DIR/schema-push.mjs")"
echo "$second"
if [[ "$second" != *"已经和 schema 一致"* ]]; then
  echo "第二次同步还有变更，schema-push.mjs 的结果不稳定" >&2
  exit 1
fi

echo "schema-push.mjs 的结果和 Prisma CLI 一致"
