#!/bin/bash
# 按 git worktree 算出本地开发的隔离参数，让多个 worktree 能同时开发、共用本机的基础服务。
# 主目录沿用默认值；其他 worktree 用自己的库名、端口、MQTT topic 前缀、本机 k3s 里的 agent namespace 和集群 id。
# 只算、不写文件：tools/dev/worktree-env.sh、tools/dev/dev-services.sh、tools/e2e/lib.sh 都 source 这个文件。
#
# 用法：source tools/dev/worktree.sh，然后读下面导出的 CYCLOPS_WT_* 变量。

_cyclops_wt_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

# worktree 名：主目录为空；其他 worktree 取目录名，只留小写字母、数字和 -，太长时截断并加短哈希
_cyclops_wt_name() {
  local git_dir common_dir name hash
  git_dir="$(git -C "$_cyclops_wt_dir" rev-parse --absolute-git-dir)"
  common_dir="$(cd "$_cyclops_wt_dir" && cd "$(git rev-parse --git-common-dir)" && pwd -P)"
  if [ "$(cd "$git_dir" && pwd -P)" = "$common_dir" ]; then
    return
  fi
  name="$(basename "$_cyclops_wt_dir" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9-]+/-/g; s/^-+//; s/-+$//')"
  if [ "${#name}" -gt 30 ]; then
    hash="$(printf '%s' "$name" | cksum | cut -d' ' -f1)"
    name="${name:0:24}"
    name="${name%-}-${hash:0:5}"
  fi
  printf '%s' "$name"
}

CYCLOPS_WT_NAME="$(_cyclops_wt_name)"

if [ -z "$CYCLOPS_WT_NAME" ]; then
  CYCLOPS_WT_DB_NAME="cyclops"
  CYCLOPS_WT_PORT=3000
  CYCLOPS_WT_TOPIC_ROOT="cyclops"
  CYCLOPS_WT_AGENT_NAMESPACE="cyclops-agent"
  CYCLOPS_WT_ENV_ID="local-k8s"
else
  CYCLOPS_WT_DB_NAME="cyclops_${CYCLOPS_WT_NAME//-/_}"
  # 端口按名字的哈希落在 3001～3098，不需要记状态；撞了就在 .env 里改 PORT
  CYCLOPS_WT_PORT=$((3001 + $(printf '%s' "$CYCLOPS_WT_NAME" | cksum | cut -d' ' -f1) % 98))
  CYCLOPS_WT_TOPIC_ROOT="cyclops-$CYCLOPS_WT_NAME"
  CYCLOPS_WT_AGENT_NAMESPACE="cyclops-agent-$CYCLOPS_WT_NAME"
  CYCLOPS_WT_ENV_ID="local-$CYCLOPS_WT_NAME"
fi

# 本地基础服务的地址：本机共用的和仓库根目录 docker-compose.yaml 起的端口、账号一致
CYCLOPS_WT_DATABASE_URL="postgresql://postgres:123456@localhost:5432/$CYCLOPS_WT_DB_NAME?schema=public"

export CYCLOPS_WT_NAME CYCLOPS_WT_DB_NAME CYCLOPS_WT_PORT CYCLOPS_WT_TOPIC_ROOT \
  CYCLOPS_WT_AGENT_NAMESPACE CYCLOPS_WT_ENV_ID CYCLOPS_WT_DATABASE_URL
