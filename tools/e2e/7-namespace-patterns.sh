#!/bin/bash
# 阶段 7 验收：按模式登记的命名空间（ADR-0011）。每个 PR 部署到自己的命名空间，
# 第一次部署自动登记，模板写进新命名空间，PR 关闭时连命名空间一起删。
# 部署和删除走根目录 action 的脚本（按名称部署、个人令牌），和应用仓库的 CI 一样；
# 登记模式、签发令牌、录模板用 services/scripts/e2e-admin.ts，和界面上走同一套函数。
# 前提：cyclops-web 在运行（just dev-web），agent 已安装（just e2e 1 会装，也推了 hello chart）。
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

require_local_cluster
require_web

admin() {
  (cd "$ROOT_DIR/services" && NODE_OPTIONS="--require dotenv/config" pnpm -s exec tsx scripts/e2e-admin.ts "$@")
}

ACCOUNT="e2e-dev"
PATTERN="e2e-pr-*"
NS="e2e-pr-1"
APP="hello"
CHART="oci://$CYCLOPS_REGISTRY_PULL/charts/hello"
REGISTRY_HOST="$CYCLOPS_REGISTRY_PULL"

CLI_PATH="$ROOT_DIR/apps/cli/dist/index.js"
(cd "$ROOT_DIR" && pnpm -s --filter @36node/cyclops-cli build >/dev/null)
OUTPUT="$(mktemp)"
LOG="$(mktemp)"
trap 'rm -f "$OUTPUT" "$LOG"' EXIT

# run_action <令牌> <环境变量...>：按名称部署或删除，输出写到 $OUTPUT、日志写到 $LOG
run_action() {
  local token="$1"
  shift
  : >"$OUTPUT"
  # lib.sh 导出的 CYCLOPS_REGISTRY 是 .cyclops/ 用法的输入，按名称部署时不能有
  env -u CYCLOPS_REGISTRY CYCLOPS_TOKEN="$token" GITHUB_WORKSPACE="$ROOT_DIR" GITHUB_OUTPUT="$OUTPUT" \
    GITHUB_REPOSITORY="e2e/namespace-patterns" \
    INPUT_CLUSTER="$LOCAL_ENV" INPUT_NAME="$APP" INPUT_CLI_PATH="$CLI_PATH" \
    "$@" bash "$ROOT_DIR/tools/deploy-action/run.sh" >"$LOG" 2>&1
}

# 个人令牌：范围写模式。签发时只校验写法，模式还没登记也能签
TOKEN="$(admin token "$ACCOUNT" "$LOCAL_ENV/$PATTERN")"
[ -n "$TOKEN" ] || fail "签发令牌失败"

remove_pr() {
  run_action "$TOKEN" INPUT_ACTION=delete INPUT_NAMESPACE="$NS" INPUT_DELETE_NAMESPACE=true
}
remove_templates() {
  admin shared-delete "$LOCAL_ENV" "$PATTERN" "$ACCOUNT" E2E_SHARED >/dev/null 2>&1 || true
  admin registry-delete "$LOCAL_ENV" "$PATTERN" "$ACCOUNT" "$REGISTRY_HOST" >/dev/null 2>&1 || true
  admin pattern-delete "$LOCAL_ENV" "$PATTERN" >/dev/null 2>&1 || true
}
# 上一次运行中途失败留下的：先删干净
remove_pr || true
k delete ns "$NS" --ignore-not-found --wait=true --timeout=120s >/dev/null
remove_templates

output() { sed -n "s/^$1=//p" "$OUTPUT"; }
# deploy_pr <命名空间> [环境变量...]
deploy_pr() {
  local ns="$1"
  shift
  run_action "$TOKEN" INPUT_NAMESPACE="$ns" INPUT_CHART="$CHART" INPUT_CHART_VERSION=0.1.0 "$@"
}
derived() {
  admin namespaces "$LOCAL_ENV" | python3 -c '
import json, sys
rows = [r for r in json.load(sys.stdin) if r["name"] == sys.argv[1]]
print((rows[0].get("pattern") or "") if rows else "-")' "$1"
}

# ── 登记模式 ────────────────────────────────────────────────────────────────
admin pattern-create "$LOCAL_ENV" "$PATTERN" "$ACCOUNT" >/dev/null || fail "登记模式 $PATTERN 失败"
if admin pattern-create "$LOCAL_ENV" "e2e-*" "$ACCOUNT" >/dev/null 2>&1; then
  fail "和已有模式重叠的 e2e-* 没有被拒绝"
fi
info "ok: 登记模式 $PATTERN，重叠的模式被拒绝"

# ── 模板：模式的账号录入，值在本进程加密 ───────────────────────────────────
printf '%s' "template-one" | admin shared-set "$LOCAL_ENV" "$PATTERN" "$ACCOUNT" E2E_SHARED >/dev/null ||
  fail "录入模板共享 Secret 失败"
printf '%s' "registry-pass-$RANDOM" |
  admin registry-set "$LOCAL_ENV" "$PATTERN" "$ACCOUNT" "$REGISTRY_HOST" e2e-bot >/dev/null ||
  fail "录入模板仓库凭证失败"
if printf 'x' | admin shared-set "$LOCAL_ENV" "$PATTERN" someone-else E2E_SHARED >"$LOG" 2>&1; then
  fail "不在模式账号里的人录入了模板"
fi
grep -q "Forbidden" "$LOG" || { cat "$LOG"; fail "模式之外的账号录模板时报错不对"; }
template_secrets="$(k -n "$AGENT_NS" get secret -l cyclops.36node.com/template -o name | wc -l | tr -d ' ')"
[ "$template_secrets" = "2" ] || fail "agent 的命名空间里应有 2 个模板 Secret，实际 $template_secrets"
info "ok: 模板存在 agent 的命名空间里；模式之外的账号不能录"

# ── 个人令牌的范围写模式 ────────────────────────────────────────────────────
if run_action "$TOKEN" INPUT_NAMESPACE="other-ns" INPUT_CHART="$CHART" INPUT_CHART_VERSION=0.1.0; then
  fail "令牌部署到了范围以外的命名空间"
fi
grep -q "403" "$LOG" || { cat "$LOG"; fail "部署到范围以外的命名空间时报错不对"; }
info "ok: 令牌范围写模式；范围以外的命名空间被拒绝"

# ── 第一次部署：自动登记、写入模板 ─────────────────────────────────────────
deploy_pr "$NS" || { cat "$LOG"; fail "部署到 $NS 失败"; }
[ "$(output status)" = "succeeded" ] || fail "status 应为 succeeded：$(cat "$OUTPUT")"
[ "$(derived "$NS")" = "$PATTERN" ] || fail "$NS 没有登记成从 $PATTERN 派生"
[ "$(k get ns "$NS" -o jsonpath='{.metadata.labels.cyclops\.36node\.com/managed}')" = "true" ] ||
  fail "$NS 没有管理标签"
shared_value() { k -n "$NS" get secret shared-secrets -o jsonpath='{.data.E2E_SHARED}' | base64 -d; }
[ "$(shared_value)" = "template-one" ] || fail "模板的共享 Secret 没有写进 $NS"
k -n "$NS" get secret cyclops-registry-credentials -o jsonpath='{.data.\.dockerconfigjson}' | base64 -d |
  grep -q '"username":"e2e-bot"' || fail "模板的仓库凭证没有写进 $NS"
k -n "$NS" get serviceaccount default -o jsonpath='{.imagePullSecrets[*].name}' |
  grep -q cyclops-registry-credentials || fail "default 服务账号没有挂上仓库凭证"
info "ok: 第一次部署自动登记 $NS（来自 $PATTERN），模板的共享 Secret 和仓库凭证写进去了，服务账号挂上了凭证"

# ── 再部署：共享 Secrets 只补缺失的键，仓库凭证按模板覆盖 ──────────────────
printf '%s' "template-two" | admin shared-set "$LOCAL_ENV" "$PATTERN" "$ACCOUNT" E2E_SHARED >/dev/null
printf '%s' "registry-pass-$RANDOM" |
  admin registry-set "$LOCAL_ENV" "$PATTERN" "$ACCOUNT" "$REGISTRY_HOST" e2e-bot-2 >/dev/null
# chart 和 values 都没变的部署会被跳过，改一个值让它真的再部署一次
deploy_pr "$NS" INPUT_SET="e2eRevision=2" || { cat "$LOG"; fail "再次部署到 $NS 失败"; }
[ "$(output status)" = "succeeded" ] || fail "再次部署的 status 应为 succeeded：$(cat "$OUTPUT")"
[ "$(shared_value)" = "template-one" ] || fail "再部署时模板覆盖了命名空间里已有的共享 Secret"
k -n "$NS" get secret cyclops-registry-credentials -o jsonpath='{.data.\.dockerconfigjson}' | base64 -d |
  grep -q '"username":"e2e-bot-2"' || fail "再部署时仓库凭证没有按模板更新"
info "ok: 再部署时已有的共享 Secret 不动，仓库凭证按模板更新"

# ── 有派生命名空间时不能删模式 ──────────────────────────────────────────────
if admin pattern-delete "$LOCAL_ENV" "$PATTERN" >/dev/null 2>&1; then
  fail "还有派生命名空间时删掉了模式"
fi
info "ok: 还有派生命名空间时不能删模式"

# ── PR 关闭：删应用连命名空间一起删 ────────────────────────────────────────
remove_pr || { cat "$LOG"; fail "删除失败"; }
[ "$(output status)" = "deleted" ] || fail "status 应为 deleted：$(cat "$OUTPUT")"
[ "$(output namespace-deleted)" = "true" ] || fail "namespace-deleted 应为 true：$(cat "$OUTPUT")"
[ "$(derived "$NS")" = "-" ] || fail "$NS 的登记没有删掉"

# 命名空间还在清理时马上重新部署：说清楚在删除，不登记
terminating=false
if [ "$(k get ns "$NS" -o jsonpath='{.status.phase}' 2>/dev/null)" = "Terminating" ]; then
  terminating=true
  if deploy_pr "$NS"; then
    fail "命名空间还在删除时部署成功了"
  fi
  grep -q "正在删除" "$LOG" || { cat "$LOG"; fail "命名空间还在删除时的报错没有说清楚"; }
fi
ns_gone() { ! k get ns "$NS" >/dev/null 2>&1; }
wait_for "集群里的 $NS 删掉了" 120 ns_gone
if [ "$terminating" = true ]; then
  info "ok: 删除后马上重新部署，报「正在删除」"
  remove_pr || true
else
  info "跳过: 命名空间删得太快，没赶上 Terminating"
fi
[ "$(derived "$NS")" = "-" ] || fail "删除后重新部署失败，却留下了 $NS 的登记"
info "ok: 删应用时命名空间一起删了，登记也删了，action 输出 namespace-deleted=true"

# ── 删不是派生的命名空间：保留 ─────────────────────────────────────────────
# 令牌只能用模式，没有固定命名空间可部署；delete 一个不存在的应用也要回 not-found，不碰命名空间
run_action "$TOKEN" INPUT_ACTION=delete INPUT_NAMESPACE="e2e-pr-404" INPUT_DELETE_NAMESPACE=true ||
  { cat "$LOG"; fail "删除不存在的应用失败"; }
[ "$(output status)" = "not-found" ] || fail "status 应为 not-found：$(cat "$OUTPUT")"
info "ok: 删除不存在的应用回 not-found"

remove_templates
[ "$(k -n "$AGENT_NS" get secret -l cyclops.36node.com/template -o name | wc -l | tr -d ' ')" = "0" ] ||
  fail "删掉模板后 agent 的命名空间里还有模板 Secret"
info "ok: 删掉模板和模式"
info "阶段 7（按模式登记的命名空间）通过"
