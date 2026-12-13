#!/bin/bash
# 安全验收（迁移计划 M2）：每个集群的 agent 只能收发自己的 topic；没登记或被吊销的连不上；
# 个人令牌只能使用签发时指定的命名空间；系统 namespace 不能部署。
# 前提：cyclops-web 在运行，agent 已安装、第二个集群已登记（just e2e 1）。
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

require_local_cluster
require_web
# 用 agent 凭证换 token 再连 broker（换不到就直接拿凭证连），能连上返回 0
mqtt_login() { [ "$(client login "$1" "$2")" = "connected" ]; }
# 用 agent 凭证换 MQTT token 的 HTTP 状态码
token_status() {
  curl -s -o /dev/null -w '%{http_code}' -u "$1:$2" -X POST "$CYCLOPS_URL/api/agent/mqtt-token"
}
[ -f "$E2E_STATE_DIR/$OTHER_ENV.password" ] || fail "没有 agent 凭证：先执行 just e2e 1"
OTHER="agent:$OTHER_ENV"
OTHER_PW="$(agent_password "$OTHER_ENV")"

# ── broker ACL（token 里的 acl）───────────────────────────────────────────
T="$MQTT_ROOT/env"
[ "$(client probe pub "$T/$OTHER_ENV/presence" "$OTHER" "$OTHER_PW")" = "delivered" ] ||
  fail "agent 不能发布自己集群的 presence"
[ "$(client probe pub "$T/$LOCAL_ENV/cmd" "$OTHER" "$OTHER_PW")" = "blocked" ] ||
  fail "agent 能给别的集群发指令"
[ "$(client probe pub "$T/$OTHER_ENV/cmd" "$OTHER" "$OTHER_PW")" = "blocked" ] ||
  fail "agent 能给自己发指令（指令只能由 cyclops 下发）"
[ "$(client probe pub "$T/$LOCAL_ENV/state/helm.x.y" "$OTHER" "$OTHER_PW")" = "blocked" ] ||
  fail "agent 能冒充别的集群上报状态"
[ "$(client probe sub "$T/$LOCAL_ENV/cmd" "$OTHER" "$OTHER_PW")" = "blocked" ] ||
  fail "agent 能订阅别的集群的指令"
[ "$(client probe pub "other-root/env/$OTHER_ENV/presence" "$OTHER" "$OTHER_PW")" = "blocked" ] ||
  fail "agent 能发布到别的 topic 前缀（共用 broker 时会串到别的 cyclops）"
info "ok: agent 只能收发自己集群、自己前缀下的 topic"

# ── 登记与吊销 ──────────────────────────────────────────────────────────────
[ "$(token_status agent:no-such-env cya_whatever)" = "401" ] || fail "没登记的集群换到了 token"
[ "$(token_status "$OTHER" cya_wrong-password)" = "401" ] || fail "错误的凭证换到了 token"
if mqtt_login agent:no-such-env cya_whatever; then fail "没登记的集群连上了 broker"; fi
if mqtt_login "$OTHER" cya_wrong-password; then fail "错误的凭证连上了 broker"; fi
info "ok: 没登记的集群、错误的凭证都换不到 token、连不上"

api -X DELETE "$CYCLOPS_URL/api/deploy/environments/e2e-temp/credential" >/dev/null
ensure_environment e2e-temp
TEMP_PW="$(agent_password e2e-temp)"
mqtt_login agent:e2e-temp "$TEMP_PW" || fail "新登记的集群连不上"
api -X DELETE "$CYCLOPS_URL/api/deploy/environments/e2e-temp/credential" | grep -q '"ok":true' ||
  fail "吊销失败"
[ "$(token_status agent:e2e-temp "$TEMP_PW")" = "401" ] || fail "吊销后还能换到 token"
if mqtt_login agent:e2e-temp "$TEMP_PW"; then fail "吊销后还能连上"; fi
info "ok: 吊销后换不到 token、连不上"

# 已经换到的 token 在有效期内还能用（ADR-0008）；到期时 broker 断开连接
[ "$(client expire "$OTHER_ENV" 5)" = "disconnected" ] || fail "token 到期后连接没有被断开"
info "ok: token 到期后 broker 断开连接"

# ── 个人令牌的命名空间授权 ──────────────────────────────────────────────────
APP="e2e-scope-$(date +%s)"
issue_personal_token "$LOCAL_ENV/$APP"
TMP="$(mktemp -d)"
cleanup() {
  named_cyclops deploy --cluster "$LOCAL_ENV" --namespace "$APP" --name "$APP" \
    --action delete >/dev/null 2>&1 || true
  revoke_personal_token
  rm -r "$TMP"
}
trap cleanup EXIT

app_api() {
  curl -s -o "$TMP/response" -w '%{http_code}' -H "authorization: Bearer $E2E_PERSONAL_TOKEN" \
    -H "content-type: application/json" "$@"
}
check_scope() {
  local cluster="$1" namespace="$2" status="$3"
  code="$(app_api -X POST "$CYCLOPS_URL/api/deploy/apps/apply" \
    -d "$(jq -nc --arg cluster "$cluster" --arg ns "$namespace" --arg name "$APP" \
      --arg chart "oci://$CYCLOPS_REGISTRY_PULL/charts/hello" \
      '{cluster:$cluster,namespace:$ns,name:$name,chartRef:$chart,mode:"create-only"}')")"
  [ "$code" = "$status" ] || fail "命名空间授权结果不对：$cluster/$namespace 应返回 $status，实际 $code"
}
check_scope "$LOCAL_ENV" "$APP" 200
check_scope "$OTHER_ENV" "$APP" 403
check_scope "$LOCAL_ENV" "unassigned-namespace" 403
code="$(app_api -X POST "$CYCLOPS_URL/api/deploy/environments" -d '{"id":"e2e-unassigned"}')"
[ "$code" = "403" ] || fail "个人令牌能登记集群（HTTP $code）"
code="$(curl -s -o /dev/null -w '%{http_code}' -H "authorization: Bearer not-a-token" "$CYCLOPS_URL/api/deploy/environments")"
[ "$code" = "401" ] || fail "无效令牌没有被拒绝（HTTP $code）"
info "ok: 个人令牌只允许签发时指定的集群和命名空间"

# ── 受保护的 namespace ─────────────────────────────────────────────────────
cat >"$TMP/protected.json" <<JSON
{"type":"helm","release":"e2e-evil","namespace":"kube-system",
 "chart":{"ref":"oci://$CYCLOPS_REGISTRY_PULL/charts/hello","version":"0.1.0"}}
JSON
if client send $LOCAL_ENV deploy "$TMP/protected.json" >"$TMP/out.json" 2>/dev/null; then
  fail "agent 接受了部署到 kube-system"
fi
grep -q "受保护" "$TMP/out.json" || fail "部署到 kube-system 没有以受保护为由拒绝: $(cat "$TMP/out.json")"
if h status e2e-evil -n kube-system >/dev/null 2>&1; then fail "kube-system 里出现了 release"; fi
info "ok: 系统 namespace 不能部署"

# ── 不接管别的工具装的 release ──────────────────────────────────────────────
h uninstall e2e-foreign -n e2e-foreign --ignore-not-found >/dev/null 2>&1 || true
h install e2e-foreign "$ROOT_DIR/apps/sample-app/chart" -n e2e-foreign --create-namespace >/dev/null
BEFORE="$(h status e2e-foreign -n e2e-foreign -o json | python3 -c 'import json,sys; print(json.load(sys.stdin)["version"])')"
cat >"$TMP/foreign.json" <<JSON
{"type":"helm","release":"e2e-foreign","namespace":"e2e-foreign",
 "chart":{"ref":"oci://$CYCLOPS_REGISTRY_PULL/charts/hello","version":"0.1.0"}}
JSON
if client send $LOCAL_ENV deploy "$TMP/foreign.json" >"$TMP/out.json" 2>/dev/null; then
  fail "agent 接管了不是 cyclops 部署的 release"
fi
grep -q "拒绝接管" "$TMP/out.json" || fail "部署到已有 release 没有以拒绝接管为由失败: $(cat "$TMP/out.json")"
printf '{"type":"helm","release":"e2e-foreign","namespace":"e2e-foreign"}' >"$TMP/foreign-target.json"
if client send $LOCAL_ENV uninstall "$TMP/foreign-target.json" >"$TMP/out.json" 2>/dev/null; then
  fail "agent 卸载了不是 cyclops 部署的 release"
fi
AFTER="$(h status e2e-foreign -n e2e-foreign -o json | python3 -c 'import json,sys; print(json.load(sys.stdin)["version"])')"
[ "$BEFORE" = "$AFTER" ] || fail "不是 cyclops 部署的 release 被改动了（revision $BEFORE -> $AFTER）"
h uninstall e2e-foreign -n e2e-foreign >/dev/null
k delete ns e2e-foreign --wait=false >/dev/null
info "ok: 不接管、不卸载别的工具装的 release"

info "阶段 4（安全）通过"
