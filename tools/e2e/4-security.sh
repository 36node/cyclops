#!/bin/bash
# 安全验收（迁移计划 M2）：每个集群的 agent 只能收发自己的 topic；没登记或被吊销的连不上；
# 应用 token 只能操作自己的应用；系统 namespace 不能部署。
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

# ── 应用 token ─────────────────────────────────────────────────────────────
code="$(curl -s -o /dev/null -w '%{http_code}' -H "authorization: Bearer $CYCLOPS_TOKEN" -H "content-type: application/json" \
  -X POST "$CYCLOPS_URL/api/deploy/apps/sample-app/token" -d '{"clusters":[]}')"
[ "$code" = "400" ] || fail "签发应用 token 时不指定集群没有被拒绝（HTTP $code）"
# 只允许部署到 本地集群
APP_TOKEN="$(api -X POST "$CYCLOPS_URL/api/deploy/apps/sample-app/token" -d '{"clusters":["'"$LOCAL_ENV"'"]}' |
  python3 -c 'import json,sys; print(json.load(sys.stdin)["token"])')"
[ -n "$APP_TOKEN" ] || fail "签发应用 token 失败"
VERSION="0.1.0-sec.$(date +%s)"
CYCLOPS_TOKEN="$APP_TOKEN" cyclops release --dir "$ROOT_DIR/apps/sample-app" --version "$VERSION" \
  --registry "$CYCLOPS_REGISTRY" --pull-registry "$CYCLOPS_REGISTRY_PULL" --plain-http >/dev/null 2>&1 ||
  fail "应用 token 不能发布自己的应用"
# 另一个应用：同一个 chart，换一个应用 id
OTHER_APP="$(mktemp -d)"
cp -R "$ROOT_DIR/apps/sample-app/chart" "$OTHER_APP/chart"
cp -R "$ROOT_DIR/apps/sample-app/.cyclops" "$OTHER_APP/.cyclops"
printf 'type: helm\nid: e2e-other-app\nname: Other App\nchart: chart\n' >"$OTHER_APP/.cyclops/cyclops.yaml"
if CYCLOPS_TOKEN="$APP_TOKEN" cyclops release --dir "$OTHER_APP" --version "$VERSION" \
  --registry "$CYCLOPS_REGISTRY" --pull-registry "$CYCLOPS_REGISTRY_PULL" --plain-http >/dev/null 2>&1; then
  fail "应用 token 发布了别的应用"
fi
rm -rf "$OTHER_APP"
code="$(curl -s -o /dev/null -w '%{http_code}' -H "authorization: Bearer $APP_TOKEN" -H "content-type: application/json" \
  -X POST "$CYCLOPS_URL/api/deploy/deployments" -d '{"appId":"cyclops","environmentId":"'"$LOCAL_ENV"'","profile":"uat"}')"
[ "$code" = "403" ] || fail "应用 token 部署别的应用没有被拒绝（HTTP $code）"
code="$(curl -s -o /dev/null -w '%{http_code}' -H "authorization: Bearer $APP_TOKEN" -H "content-type: application/json" \
  -X POST "$CYCLOPS_URL/api/deploy/environments" -d '{"id":"hacked"}')"
[ "$code" = "403" ] || fail "应用 token 登记集群没有被拒绝（HTTP $code）"
code="$(curl -s -o /dev/null -w '%{http_code}' -H "authorization: Bearer not-a-token" "$CYCLOPS_URL/api/deploy/environments")"
[ "$code" = "401" ] || fail "无效 token 没有被拒绝（HTTP $code）"
info "ok: 应用 token 只能操作自己的应用"

# 应用 token 只能部署到签发时指定的集群
app_api() { curl -s -o "$1" -w '%{http_code}' -H "authorization: Bearer $APP_TOKEN" -H "content-type: application/json" "${@:2}"; }
OUT="$(mktemp)"
code="$(app_api "$OUT" -X POST "$CYCLOPS_URL/api/deploy/deployments" \
  -d "{\"appId\":\"sample-app\",\"environmentId\":\"$OTHER_ENV\",\"profile\":\"uat\",\"version\":\"$VERSION\"}")"
[ "$code" = "403" ] || fail "token 部署到未授权的集群没有被拒绝（HTTP $code）: $(cat "$OUT")"
code="$(app_api "$OUT" -X PUT "$CYCLOPS_URL/api/deploy/targets/variables" \
  -d "{\"appId\":\"sample-app\",\"environmentId\":\"$OTHER_ENV\",\"profile\":\"uat\",\"values\":{}}")"
[ "$code" = "403" ] || fail "token 修改未授权集群上的变量没有被拒绝（HTTP $code）"
# 授权的集群不会因为这条规则被拒绝（profile 不存在是 400，不是 403）
code="$(app_api "$OUT" -X POST "$CYCLOPS_URL/api/deploy/deployments" \
  -d "{\"appId\":\"sample-app\",\"environmentId\":\"$LOCAL_ENV\",\"profile\":\"nope\",\"version\":\"$VERSION\"}")"
[ "$code" = "400" ] || fail "token 在授权的集群上应该走到 profile 校验（400），实际 HTTP $code: $(cat "$OUT")"
rm -f "$OUT"
info "ok: 应用 token 只能部署到签发时指定的集群"

# ── 目标归属：不能通过 profile 里的 release / namespace 去覆盖别的应用 ──────────
SQUAT="$(mktemp -d)"
mkdir -p "$SQUAT/.cyclops/envs"
cp -R "$ROOT_DIR/apps/sample-app/chart" "$SQUAT/chart"
printf 'type: helm\nid: e2e-squatter\nname: Squatter\nchart: chart\n' >"$SQUAT/.cyclops/cyclops.yaml"
# 把自己的 release / namespace 指到 cyclops-uat（应用 cyclops 的部署目标）
printf 'release: cyclops-uat\nnamespace: cyclops-uat\n' >"$SQUAT/.cyclops/envs/uat.yaml"
cyclops release --dir "$SQUAT" --version "0.1.0-squat.$(date +%s)" \
  --registry "$CYCLOPS_REGISTRY" --pull-registry "$CYCLOPS_REGISTRY_PULL" --plain-http >/dev/null 2>&1
if k get ns cyclops-uat >/dev/null 2>&1; then
  out="$(api -X POST "$CYCLOPS_URL/api/deploy/deployments" -d '{"appId":"e2e-squatter","environmentId":"'"$LOCAL_ENV"'","profile":"uat"}')"
  echo "$out" | grep -q "TARGET_OWNED_BY_ANOTHER_APP" || fail "一个应用可以覆盖另一个应用的部署目标: $out"
  info "ok: 不能把自己的 release / namespace 指到别的应用的目标上"
else
  info "跳过目标归属检查：cyclops-uat 没有部署（先跑 just e2e 3）"
fi
rm -rf "$SQUAT"

# ── 受保护的 namespace ─────────────────────────────────────────────────────
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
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
