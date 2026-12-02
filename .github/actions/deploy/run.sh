#!/usr/bin/env bash
# cyclops deploy action 的实现：按输入调用 CLI 镜像，把结果写到 GITHUB_OUTPUT。
# 输入都来自环境变量（见 action.yml）。本地验收：just e2e 6。
set -euo pipefail

fail() {
  echo "::error::$1"
  exit 1
}

for name in CYCLOPS_URL CYCLOPS_TOKEN INPUT_APP INPUT_CLUSTER INPUT_PROFILE; do
  [ -n "${!name:-}" ] || fail "缺少输入 ${name#INPUT_}"
done

ACTION="${INPUT_ACTION:-deploy}"
case "$ACTION" in
  deploy | uninstall) ;;
  *) fail "action 只能是 deploy 或 uninstall，收到 $ACTION" ;;
esac

WORKSPACE="${GITHUB_WORKSPACE:-$PWD}"
DIR="${INPUT_DIR:-.}"
CLI_IMAGE="${INPUT_CLI_IMAGE:-harbor.36node.com/cyclops/cli:latest}"
# 结果文件放在工作目录里：CLI 在容器里运行，只有这个目录是挂进去的
RESULT_NAME=".cyclops-result-$$.json"
RESULT_FILE="$WORKSPACE/$RESULT_NAME"
trap 'rm -f "$RESULT_FILE"' EXIT

cyclops() {
  docker run --rm -v "$WORKSPACE:/work" \
    -e CYCLOPS_URL -e CYCLOPS_TOKEN -e CYCLOPS_REGISTRY \
    -e CYCLOPS_REGISTRY_USERNAME -e CYCLOPS_REGISTRY_PASSWORD \
    "$CLI_IMAGE" "$@"
}

output() {
  echo "$1=$2" >>"${GITHUB_OUTPUT:-/dev/null}"
}

if [ "$ACTION" = "deploy" ] && [ "${INPUT_PUBLISH:-true}" = "true" ] && [ -n "${INPUT_VERSION:-}" ]; then
  [ -n "${CYCLOPS_REGISTRY:-}" ] || fail "发布版本需要输入 registry"
  release_args=(release --version "$INPUT_VERSION" --dir "$DIR")
  if [ -n "${INPUT_ALIAS:-}" ]; then
    release_args+=(--alias "${INPUT_PROFILE}=${INPUT_ALIAS}")
  fi
  if [ "${INPUT_PLAIN_HTTP:-false}" = "true" ]; then
    release_args+=(--plain-http)
  fi
  while IFS= read -r line; do
    # 去掉首尾空白，跳过空行
    line="$(printf '%s' "$line" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')"
    [ -n "$line" ] || continue
    case "$line" in
      *=*) release_args+=(--set "$line") ;;
      *) fail "set 的每一行都要是 key=value，收到：$line" ;;
    esac
  done <<<"${INPUT_SET:-}"
  cyclops "${release_args[@]}"
fi

deploy_args=(deploy --app "$INPUT_APP" --cluster "$INPUT_CLUSTER" --profile "$INPUT_PROFILE"
  --result-file "/work/$RESULT_NAME")
if [ -n "${INPUT_VERSION:-}" ]; then
  deploy_args+=(--version "$INPUT_VERSION")
fi
if [ "$ACTION" = "uninstall" ]; then
  deploy_args+=(--uninstall)
  if [ "${INPUT_IF_DEPLOYED:-true}" = "true" ]; then
    deploy_args+=(--if-deployed)
  fi
fi
if [ "${INPUT_WAIT:-true}" != "true" ]; then
  deploy_args+=(--no-wait)
fi

code=0
cyclops "${deploy_args[@]}" || code=$?

# 失败时也把结果交出去：后面的通知步骤要用
if [ -f "$RESULT_FILE" ]; then
  output deployment-id "$(jq -r '.id // ""' "$RESULT_FILE")"
  output version "$(jq -r '.version // ""' "$RESULT_FILE")"
  output status "$(jq -r '.status' "$RESULT_FILE")"
else
  output status failed
fi

if [ "$code" -ne 0 ]; then
  fail "$ACTION $INPUT_APP → $INPUT_CLUSTER/$INPUT_PROFILE 失败"
fi
