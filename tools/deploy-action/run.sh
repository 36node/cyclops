#!/usr/bin/env bash
# cyclops deploy action 的实现：按输入调用 cyclops CLI（npm 包 @36node/cyclops-cli），把结果写到 GITHUB_OUTPUT。
# 输入都来自环境变量（见 action.yml）。本地验收：just e2e 6。
set -euo pipefail

fail() {
  echo "::error::$1"
  exit 1
}

for name in CYCLOPS_URL CYCLOPS_TOKEN; do
  [ -n "${!name:-}" ] || fail "缺少输入 $name"
done

WORKSPACE="${GITHUB_WORKSPACE:-$PWD}"
# 结果文件和 CLI 都放在临时目录，不在仓库的工作目录里留下文件
TEMP_DIR="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/cyclops-action.XXXXXX")"
RESULT_FILE="$TEMP_DIR/result.json"
trap 'rm -rf "$TEMP_DIR"' EXIT

# CLI：cli-path 指向本地构建的 dist/index.js（cyclops 仓库自己的 CI 和本地验收用），
# 否则第一次调用时从 npm 装 cli-version（输入校验失败时不必等安装）
CLI=""
ensure_cli() {
  [ -z "$CLI" ] || return 0
  if [ -n "${INPUT_CLI_PATH:-}" ]; then
    case "$INPUT_CLI_PATH" in
      /*) CLI="$INPUT_CLI_PATH" ;;
      *) CLI="$WORKSPACE/$INPUT_CLI_PATH" ;;
    esac
    [ -f "$CLI" ] || fail "找不到 cli-path 指向的 CLI：$INPUT_CLI_PATH"
    return 0
  fi
  local package="@36node/cyclops-cli@${INPUT_CLI_VERSION:-latest}"
  npm install --prefix "$TEMP_DIR/cli" --no-audit --no-fund --loglevel=error "$package" >/dev/null ||
    fail "安装 $package 失败"
  CLI="$TEMP_DIR/cli/node_modules/@36node/cyclops-cli/dist/index.js"
}

# 相对路径（--values-file）都相对仓库根目录
cyclops() {
  ensure_cli
  (cd "$WORKSPACE" && node "$CLI" "$@")
}

output() {
  echo "$1=$2" >>"${GITHUB_OUTPUT:-/dev/null}"
}

# 把 set 输入（每行一个 key=value）展开成 --set 参数，放进 SET_ARGS
SET_ARGS=()
collect_set_args() {
  while IFS= read -r line; do
    # 去掉首尾空白，跳过空行
    line="$(printf '%s' "$line" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')"
    [ -n "$line" ] || continue
    case "$line" in
      *=*) SET_ARGS+=(--set "$line") ;;
      *) fail "set 的每一行都要是 key=value，收到：$line" ;;
    esac
  done <<<"${INPUT_SET:-}"
}

write_outputs() {
  if [ -f "$RESULT_FILE" ]; then
    output deployment-id "$(jq -r '.id // ""' "$RESULT_FILE")"
    output version "$(jq -r '.revision // ""' "$RESULT_FILE")"
    output status "$(jq -r '.status' "$RESULT_FILE")"
    output app-url "$(jq -r '.appUrl // ""' "$RESULT_FILE")"
  else
    output status failed
  fi
}

# target 由 action 解析，共用下面按名称部署的参数和输出。
if [ -n "${INPUT_TARGET:-}" ]; then
  [ -z "${INPUT_CLUSTER:-}${INPUT_NAMESPACE:-}${INPUT_NAME:-}${INPUT_VALUES_FILE:-}" ] ||
    fail "target 不能和 cluster、namespace、name、values-file 同时使用"

  npm install --prefix "$TEMP_DIR/parser" --no-audit --no-fund --ignore-scripts --loglevel=error yaml@2.9.0 zod@4.3.6 >/dev/null ||
    fail "安装部署声明解析依赖失败"
  TARGET_JSON="$(node "$(dirname "${BASH_SOURCE[0]}")/read-target.mjs" "$WORKSPACE" "$INPUT_TARGET" "$TEMP_DIR/parser")"
  INPUT_CLUSTER="$(jq -r '.cluster' <<<"$TARGET_JSON")"
  INPUT_NAMESPACE="$(jq -r '.namespace' <<<"$TARGET_JSON")"
  INPUT_NAME="$(jq -r '.name' <<<"$TARGET_JSON")"
  INPUT_VALUES_FILE="$(jq -r '.valuesFile' <<<"$TARGET_JSON")"
fi

[ -n "${INPUT_CLUSTER:-}" ] || fail "缺少输入 CLUSTER"
[ -n "${INPUT_NAME:-}" ] || fail "需要 name 或 target"

ACTION="${INPUT_ACTION:-deploy}"
case "$ACTION" in
  deploy | create-only | delete) ;;
  *) fail "action 只能是 deploy、create-only 或 delete，收到 $ACTION" ;;
esac

deploy_args=(deploy --cluster "$INPUT_CLUSTER" --name "$INPUT_NAME"
  --action "$ACTION" --result-file "$RESULT_FILE")
[ -z "${GITHUB_REPOSITORY:-}" ] || deploy_args+=(--repository "$GITHUB_REPOSITORY")
[ -z "${INPUT_NAMESPACE:-}" ] || deploy_args+=(--namespace "$INPUT_NAMESPACE")
[ -z "${INPUT_CHART:-}" ] || deploy_args+=(--chart "$INPUT_CHART")
[ -z "${INPUT_CHART_VERSION:-}" ] || deploy_args+=(--chart-version "$INPUT_CHART_VERSION")
if [ -n "${INPUT_VALUES_FILE:-}" ]; then
  [ -f "$WORKSPACE/${INPUT_VALUES_FILE#./}" ] || fail "找不到 values 文件 $INPUT_VALUES_FILE（相对仓库根目录）"
  deploy_args+=(--values-file "$WORKSPACE/${INPUT_VALUES_FILE#./}")
fi
collect_set_args
deploy_args+=(${SET_ARGS[@]+"${SET_ARGS[@]}"})
[ "${INPUT_WAIT:-true}" = "true" ] || deploy_args+=(--no-wait)
[ "${INPUT_WAIT_FOR_IDLE:-true}" = "true" ] || deploy_args+=(--no-wait-for-idle)
[ -z "${GITHUB_SHA:-}" ] || deploy_args+=(--source-sha "$GITHUB_SHA")
[ -z "${GITHUB_REF:-}" ] || deploy_args+=(--source-ref "$GITHUB_REF")
if [ -n "${GITHUB_RUN_ID:-}" ] && [ -n "${GITHUB_REPOSITORY:-}" ]; then
  deploy_args+=(--source-run-url "${GITHUB_SERVER_URL:-https://github.com}/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID")
fi

code=0
cyclops "${deploy_args[@]}" || code=$?
write_outputs
if [ "$code" -ne 0 ]; then
  fail "$ACTION ${INPUT_NAMESPACE:-（个人命名空间）}/$INPUT_NAME → $INPUT_CLUSTER 失败"
fi
