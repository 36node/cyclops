#!/bin/bash
# 验收根目录的 GitHub Action，使用本地构建的 CLI 和真实的本地 agent。
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

require_local_cluster
require_web
CLI_PATH="$ROOT_DIR/apps/cli/dist/index.js"
(cd "$ROOT_DIR" && pnpm -s --filter @36node/cyclops-cli build >/dev/null)

STAMP="$(date +%s)"
APP="action-pr-$STAMP"
VERSION="0.1.0-action.$STAMP"
CHART="oci://$CYCLOPS_REGISTRY_PULL/charts/sample-app"
TMP="$(mktemp -d)"
OUTPUT="$TMP/outputs"
issue_personal_token "$LOCAL_ENV/$APP"
cleanup() {
  named_cyclops deploy --cluster "$LOCAL_ENV" --namespace "$APP" --name "$APP" \
    --action delete >/dev/null 2>&1 || true
  k delete namespace "$APP" --ignore-not-found --wait=false >/dev/null 2>&1 || true
  revoke_personal_token
  rm -r "$TMP"
}
trap cleanup EXIT

publish_chart "$ROOT_DIR/apps/sample-app/chart" "$VERSION" "$TMP"
DECLARATION="$TMP/.cyclops/uat"
mkdir -p "$DECLARATION"
printf 'cluster: %s\nnamespace: %s\nname: %s\n' "$LOCAL_ENV" "$APP" "$APP" >"$DECLARATION/env.yaml"
cp "$ROOT_DIR/apps/sample-app/.cyclops/uat/values.yaml" "$DECLARATION/values.yaml"

run_action() {
  : >"$OUTPUT"
  env -u CYCLOPS_REGISTRY CYCLOPS_TOKEN="$E2E_PERSONAL_TOKEN" GITHUB_WORKSPACE="$TMP" GITHUB_OUTPUT="$OUTPUT" \
    INPUT_TARGET=uat INPUT_CLI_PATH="$CLI_PATH" INPUT_CHART="$CHART" INPUT_CHART_VERSION="$VERSION" \
    "$@" bash "$ROOT_DIR/tools/deploy-action/run.sh"
}
output() { sed -n "s/^$1=//p" "$OUTPUT"; }

if run_action INPUT_ACTION=restart >/dev/null 2>&1; then fail "接受了非法 action"; fi
if run_action INPUT_SET=invalid >/dev/null 2>&1; then fail "接受了非法 set"; fi
if run_action INPUT_NAMESPACE="$APP" >/dev/null 2>&1; then fail "target 和显式 namespace 可以混用"; fi

run_action INPUT_ACTION=delete
[ "$(output status)" = not-found ] || fail "未部署应用的清理结果不是 not-found"

run_action INPUT_SET="$(printf 'fullnameOverride=%s\n image.tag=stable-alpine\n' "$APP")"
[ "$(output status)" = succeeded ] || fail "Action 按目标声明部署失败"
[ -n "$(output deployment-id)" ] && [ -n "$(output app-url)" ] || fail "部署输出不完整"
image="$(k -n "$APP" get "deploy/$APP" -o jsonpath='{.spec.template.spec.containers[0].image}')"
[ "$image" = nginx:stable-alpine ] || fail "set 未覆盖镜像"

run_action INPUT_TARGET='' INPUT_CLUSTER="$LOCAL_ENV" INPUT_NAMESPACE="$APP" INPUT_NAME="$APP" \
  INPUT_CHART_VERSION='' INPUT_ACTION=delete
case "$(output status)" in
  deleted|not-found) ;;
  *) fail "Action 按显式名称删除失败" ;;
esac
if h status "$APP" -n "$APP" >/dev/null 2>&1; then fail "release 仍然存在"; fi
k get namespace "$APP" >/dev/null
info "阶段 6 通过：target 部署、显式名称清理、输出和输入校验"
