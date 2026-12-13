#!/bin/bash
# 把这个 worktree 的本地开发参数（见 tools/dev/worktree.sh）写进根目录 .env 末尾带标记的一段。
# 重复执行只替换这一段，.env 里的其他内容原样保留，也不会输出到终端。`just setup` 会调用它。

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# shellcheck source=tools/dev/worktree.sh
source "$ROOT_DIR/tools/dev/worktree.sh"

ENV_FILE="$ROOT_DIR/.env"
BEGIN="# >>> worktree（tools/dev/worktree-env.sh 生成，重新执行会覆盖这一段）"
END="# <<< worktree"

block="$BEGIN
DATABASE_URL=$CYCLOPS_WT_DATABASE_URL
PORT=$CYCLOPS_WT_PORT
MQTT_TOPIC_ROOT=$CYCLOPS_WT_TOPIC_ROOT
CYCLOPS_LOCAL_AGENT_NAMESPACE=$CYCLOPS_WT_AGENT_NAMESPACE
CYCLOPS_LOCAL_ENV_ID=$CYCLOPS_WT_ENV_ID
$END"

touch "$ENV_FILE"
tmp="$(mktemp)"
# 去掉旧的一段，再把新的追加到末尾（后出现的值覆盖前面同名的）
awk -v begin="$BEGIN" -v end="$END" '
  $0 == begin { skip = 1; next }
  $0 == end { skip = 0; next }
  !skip { print }
' "$ENV_FILE" >"$tmp"
printf '%s\n' "$block" >>"$tmp"
cat "$tmp" >"$ENV_FILE"
rm -f "$tmp"

echo "[worktree] ${CYCLOPS_WT_NAME:-主目录}：库 ${CYCLOPS_WT_DB_NAME}，端口 ${CYCLOPS_WT_PORT}，topic 前缀 ${CYCLOPS_WT_TOPIC_ROOT}，agent namespace ${CYCLOPS_WT_AGENT_NAMESPACE}，集群 $CYCLOPS_WT_ENV_ID"
