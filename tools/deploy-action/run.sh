#!/usr/bin/env bash
# cyclops deploy action 的实现：按输入调用 cyclops CLI（npm 包 @36node/cyclops-cli），把结果写到 GITHUB_OUTPUT。
# 输入都来自环境变量（见 action.yml）。本地验收：just e2e 6。
set -euo pipefail

fail() {
  echo "::error::$1"
  exit 1
}

for name in CYCLOPS_URL CYCLOPS_TOKEN; do
  [ -n "${!name:-}" ] || fail "缺少输入 ${name#INPUT_}"
done

WORKSPACE="${GITHUB_WORKSPACE:-$PWD}"
DIR="${INPUT_DIR:-.}"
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

# 相对路径（--dir、--values-file）都相对仓库根目录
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
    output version "$(jq -r '.version // .revision // ""' "$RESULT_FILE")"
    output status "$(jq -r '.status' "$RESULT_FILE")"
    output app-url "$(jq -r '.appUrl // ""' "$RESULT_FILE")"
    output namespace-deleted "$(jq -r 'if .namespace == "deleted" then "true" else "false" end' "$RESULT_FILE")"
  else
    output status failed
  fi
}

# target 由 action 解析，共用下面按名称部署的参数和输出。
NAMED_COMMAND=apply
if [ -n "${INPUT_TARGET:-}" ]; then
  [ -z "${INPUT_CLUSTER:-}${INPUT_NAMESPACE:-}${INPUT_NAME:-}${INPUT_VALUES_FILE:-}${INPUT_APP:-}${INPUT_PROFILE:-}${INPUT_ALIAS:-}" ] ||
    fail "target 不能和 cluster、namespace、name、values-file、app、profile 或 alias 同时使用"
  [ "$DIR" = "." ] || fail "target 从仓库根目录读取 .cyclops/，不能同时指定 dir"

  npm install --prefix "$TEMP_DIR/parser" --no-audit --no-fund --ignore-scripts --loglevel=error yaml@2.9.0 zod@4.3.6 >/dev/null ||
    fail "安装部署声明解析依赖失败"
  TARGET_JSON="$(node "$(dirname "${BASH_SOURCE[0]}")/read-target.mjs" "$WORKSPACE" "$INPUT_TARGET" "$TEMP_DIR/parser")"
  INPUT_CLUSTER="$(jq -r '.cluster' <<<"$TARGET_JSON")"
  INPUT_NAMESPACE="$(jq -r '.namespace' <<<"$TARGET_JSON")"
  INPUT_NAME="$(jq -r '.name' <<<"$TARGET_JSON")"
  INPUT_VALUES_FILE="$(jq -r '.valuesFile' <<<"$TARGET_JSON")"
  NAMED_COMMAND=deploy
fi

[ -n "${INPUT_CLUSTER:-}" ] || fail "缺少输入 CLUSTER"

# ─── 按名称创建或更新应用并部署（个人令牌） ───────────────────────────────
if [ -n "${INPUT_NAME:-}" ]; then
  [ -z "${INPUT_APP:-}${INPUT_PROFILE:-}${INPUT_ALIAS:-}" ] ||
    fail "填了 name 就不要再填 app、profile、alias（那是 .cyclops/ 的用法）"
  if [ -n "${INPUT_VERSION:-}" ] || [ -n "${CYCLOPS_REGISTRY:-}" ]; then
    fail "填了 name 时用 chart、chart-version；version、registry 是 .cyclops/ 的用法"
  fi
  ACTION="${INPUT_ACTION:-deploy}"
  case "$ACTION" in
    deploy | create-only | delete) ;;
    *) fail "填了 name 时 action 只能是 deploy、create-only 或 delete，收到 $ACTION" ;;
  esac

  apply_args=("$NAMED_COMMAND" --cluster "$INPUT_CLUSTER" --name "$INPUT_NAME"
    --action "$ACTION" --result-file "$RESULT_FILE")
  [ -z "${GITHUB_REPOSITORY:-}" ] || apply_args+=(--repository "$GITHUB_REPOSITORY")
  [ -z "${INPUT_NAMESPACE:-}" ] || apply_args+=(--namespace "$INPUT_NAMESPACE")
  [ -z "${INPUT_CHART:-}" ] || apply_args+=(--chart "$INPUT_CHART")
  [ -z "${INPUT_CHART_VERSION:-}" ] || apply_args+=(--chart-version "$INPUT_CHART_VERSION")
  if [ -n "${INPUT_VALUES_FILE:-}" ]; then
    [ -f "$WORKSPACE/${INPUT_VALUES_FILE#./}" ] || fail "找不到 values 文件 $INPUT_VALUES_FILE（相对仓库根目录）"
    apply_args+=(--values-file "$WORKSPACE/${INPUT_VALUES_FILE#./}")
  fi
  collect_set_args
  apply_args+=(${SET_ARGS[@]+"${SET_ARGS[@]}"})
  [ "${INPUT_WAIT:-true}" = "true" ] || apply_args+=(--no-wait)
  [ "${INPUT_WAIT_FOR_IDLE:-true}" = "true" ] || apply_args+=(--no-wait-for-idle)
  if [ "${INPUT_DELETE_NAMESPACE:-false}" = "true" ]; then
    echo "::warning::delete-namespace 已废弃并忽略；删除应用保留命名空间"
  fi
  [ -z "${GITHUB_SHA:-}" ] || apply_args+=(--source-sha "$GITHUB_SHA")
  [ -z "${GITHUB_REF:-}" ] || apply_args+=(--source-ref "$GITHUB_REF")
  if [ -n "${GITHUB_RUN_ID:-}" ] && [ -n "${GITHUB_REPOSITORY:-}" ]; then
    apply_args+=(--source-run-url "${GITHUB_SERVER_URL:-https://github.com}/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID")
  fi

  code=0
  cyclops "${apply_args[@]}" || code=$?
  write_outputs
  if [ "$code" -ne 0 ]; then
    fail "$ACTION ${INPUT_NAMESPACE:-（个人命名空间）}/$INPUT_NAME → $INPUT_CLUSTER 失败"
  fi
  exit 0
fi

# ─── 旧用法：发布 .cyclops/ 并部署 ─────────────────────────────────────────
for name in INPUT_APP INPUT_PROFILE; do
  [ -n "${!name:-}" ] || fail "缺少输入 ${name#INPUT_}（或者改用 name）"
done

ACTION="${INPUT_ACTION:-deploy}"
case "$ACTION" in
  deploy | uninstall) ;;
  *) fail "action 只能是 deploy 或 uninstall，收到 $ACTION" ;;
esac

if [ "$ACTION" = "deploy" ] && [ "${INPUT_PUBLISH:-true}" = "true" ] && [ -n "${INPUT_VERSION:-}" ]; then
  [ -n "${CYCLOPS_REGISTRY:-}" ] || fail "发布版本需要输入 registry"
  release_args=(release --version "$INPUT_VERSION" --dir "$DIR")
  if [ -n "${INPUT_ALIAS:-}" ]; then
    release_args+=(--alias "${INPUT_PROFILE}=${INPUT_ALIAS}")
  fi
  if [ "${INPUT_PLAIN_HTTP:-false}" = "true" ]; then
    release_args+=(--plain-http)
  fi
  collect_set_args
  release_args+=(${SET_ARGS[@]+"${SET_ARGS[@]}"})
  cyclops "${release_args[@]}"
fi

deploy_args=(deploy --app "$INPUT_APP" --cluster "$INPUT_CLUSTER" --profile "$INPUT_PROFILE"
  --result-file "$RESULT_FILE")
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
write_outputs

if [ "$code" -ne 0 ]; then
  fail "$ACTION $INPUT_APP → $INPUT_CLUSTER/$INPUT_PROFILE 失败"
fi
