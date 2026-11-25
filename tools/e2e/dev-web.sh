#!/bin/bash
# 用本地 agent 链路的配置启动 cyclops-web（admin）：连 compose.dev 里的
# postgres / redis / emqx，认证用本地账号，部署 API 用本机开发 token。
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

(cd "$ROOT_DIR/packages/db" && pnpm -s exec prisma db push >/dev/null)
cd "$ROOT_DIR/apps/admin"
exec pnpm dev
