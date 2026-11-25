#!/bin/bash
# 阶段 2 验收：CLI 发布 .cyclops/ → cyclops 下发 → agent 执行，K8s 和 docker 都部署成功，再卸载干净。
# 前提：cyclops-web 在运行（just dev-web），两个 agent 已安装（just e2e 1 会装）。
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

require_local_cluster
require_web
VERSION="0.1.0-e2e.$(date +%s)"

envs="$(cyclops envs)"
echo "$envs" | grep -q "^local-k8s.*online" || fail "环境 local-k8s 不在线：$envs"
echo "$envs" | grep -q "^local-docker.*online" || fail "环境 local-docker 不在线：$envs"
info "ok: 两个环境在线"

api() { curl -s -H "authorization: Bearer $CYCLOPS_TOKEN" -H "content-type: application/json" "$@"; }
REF='"appId":"sample-app","environmentId":"local-k8s","profile":"uat"'
QS='appId=sample-app&environmentId=local-k8s&profile=uat'

# ── helm 应用 → local-k8s ──────────────────────────────────────────────────
cyclops release --dir "$ROOT_DIR/apps/sample-app" --version "$VERSION" \
  --registry "$CYCLOPS_REGISTRY" --pull-registry "$CYCLOPS_REGISTRY_PULL" --plain-http
# 上一次运行中途失败时可能留下变量覆盖，先清掉
api -X PUT "$CYCLOPS_URL/api/deploy/targets/variables" -d "{$REF,\"values\":{}}" >/dev/null
out="$(cyclops deploy --app sample-app --env local-k8s --profile uat --version "$VERSION")"
echo "$out"
echo "$out" | grep -q "STATUS: deployed" || fail "部署日志不完整（没有 helm 的输出）"
wait_for "sample-app-uat 2 个副本就绪" 120 \
  k -n sample-app-uat wait --for=condition=Available deploy/sample-app-uat --timeout=1s
[ "$(k -n sample-app-uat get deploy sample-app-uat -o jsonpath='{.spec.replicas}')" = "2" ] ||
  fail "profile uat 的 replicas 覆盖没有生效"
info "ok: profile 的 values 覆盖生效（replicas=2）"

# 状态由 agent 主动上报、cyclops 存库：不发任何查询，等上报的快照变成 2/2
target_ready() {
  curl -s -H "authorization: Bearer $CYCLOPS_TOKEN" "$CYCLOPS_URL/api/deploy/targets?environmentId=local-k8s" |
    python3 -c '
import json, sys
rows = [t for t in json.load(sys.stdin)["targets"] if t["appId"] == "sample-app" and t["profile"] == "uat"]
live = rows[0]["live"] if rows else None
ok = bool(live) and live["installed"] and any(w["ready"] == 2 and w["desired"] == 2 for w in live["workloads"])
sys.exit(0 if ok else 1)'
}
wait_for "agent 上报的状态变成 2/2" 60 target_ready

# ── 功能对齐：变量覆盖、服务操作、日志、回滚（都经 cyclops 的 API）──────────────

# 变量覆盖：replicas 改成 3，重新部署后生效（优先级高于 profile 里的 2）
api -X PUT "$CYCLOPS_URL/api/deploy/targets/variables" -d "{$REF,\"values\":{\"replicas\":\"3\"}}" |
  grep -q '"value":3' || fail "保存变量覆盖失败"
api -X PUT "$CYCLOPS_URL/api/deploy/targets/variables" -d "{$REF,\"values\":{\"message\":\"x\"}}" |
  grep -q "VARIABLE_INVALID" || fail "不允许覆盖的变量被接受了"
api -X PUT "$CYCLOPS_URL/api/deploy/targets/variables" -d "{$REF,\"values\":{\"replicas\":\"3\"}}" >/dev/null
cyclops deploy --app sample-app --env local-k8s --profile uat --version "$VERSION" >/dev/null
[ "$(k -n sample-app-uat get deploy sample-app-uat -o jsonpath='{.spec.replicas}')" = "3" ] ||
  fail "变量覆盖没有生效"
info "ok: 变量覆盖生效（replicas=3），不可覆盖的变量被拒绝"

# 服务操作
api -X POST "$CYCLOPS_URL/api/deploy/targets/actions" -d "{$REF,\"action\":\"scale\",\"service\":\"sample-app-uat\",\"replicas\":1}" |
  grep -q '"ok":true' || fail "扩缩容失败"
[ "$(k -n sample-app-uat get deploy sample-app-uat -o jsonpath='{.spec.replicas}')" = "1" ] || fail "扩缩容没有生效"
api -X POST "$CYCLOPS_URL/api/deploy/targets/actions" -d "{$REF,\"action\":\"restart\",\"service\":\"sample-app-uat\"}" |
  grep -q '"ok":true' || fail "重启失败"
api -X POST "$CYCLOPS_URL/api/deploy/targets/actions" -d "{$REF,\"action\":\"restart\",\"service\":\"coredns\"}" |
  grep -q "AGENT_REQUEST_FAILED" || fail "不属于应用的服务没有被拒绝"
info "ok: 扩缩容、重启；不属于应用的服务被拒绝"

# 日志
wait_for "有就绪的实例" 60 k -n sample-app-uat wait --for=condition=Available deploy/sample-app-uat --timeout=1s
api "$CYCLOPS_URL/api/deploy/targets/logs?$QS&service=sample-app-uat&tail=50" >"${TMPDIR:-/tmp}/cyclops-e2e-logs.json"
grep -q "sample-app-uat-" "${TMPDIR:-/tmp}/cyclops-e2e-logs.json" || fail "日志接口没有返回实例的日志: $(head -c 300 "${TMPDIR:-/tmp}/cyclops-e2e-logs.json")"
info "ok: 日志"

# 清掉变量覆盖，后面的检查不受影响
api -X PUT "$CYCLOPS_URL/api/deploy/targets/variables" -d "{$REF,\"values\":{}}" >/dev/null

# 类型不匹配、profile 不存在都要被 cyclops 拒绝
if cyclops deploy --app sample-app --env local-docker --profile uat >/dev/null 2>&1; then
  fail "helm 应用被允许部署到 compose 环境"
fi
if cyclops deploy --app sample-app --env local-k8s --profile nope >/dev/null 2>&1; then
  fail "不存在的 profile 被接受"
fi
info "ok: 类型不匹配和未知 profile 被拒绝"

cyclops deploy --app sample-app --env local-k8s --profile uat --uninstall
if h status sample-app-uat -n sample-app-uat >/dev/null 2>&1; then fail "卸载后 release 还在"; fi
k delete ns sample-app-uat --wait=false >/dev/null 2>&1 || true
info "ok: helm 应用已卸载"

# ── 动态 profile（PR 预览环境的做法）──────────────────────────────────────────
cyclops release --dir "$ROOT_DIR/apps/sample-app" --version "$VERSION-pr" \
  --registry "$CYCLOPS_REGISTRY" --pull-registry "$CYCLOPS_REGISTRY_PULL" --plain-http \
  --alias pr-1=uat >/dev/null
cyclops deploy --app sample-app --env local-k8s --profile pr-1 --version "$VERSION-pr" >/dev/null
h status sample-app-pr-1 -n sample-app-pr-1 >/dev/null 2>&1 || fail "别名 profile 没有部署成 sample-app-pr-1"
# 之后又发布了一个不带 pr-1 的版本（别的 PR 或 main 发的）。卸载 pr-1 不指定版本，
# 必须按它上一次的部署记录来卸载，而不是按最新版本
cyclops release --dir "$ROOT_DIR/apps/sample-app" --version "$VERSION-later" \
  --registry "$CYCLOPS_REGISTRY" --pull-registry "$CYCLOPS_REGISTRY_PULL" --plain-http >/dev/null
cyclops deploy --app sample-app --env local-k8s --profile pr-1 --uninstall >/dev/null ||
  fail "发布了新版本之后，不指定版本就卸载不了 pr-1"
if h status sample-app-pr-1 -n sample-app-pr-1 >/dev/null 2>&1; then fail "pr-1 没有被卸载"; fi
k delete ns sample-app-pr-1 --wait=false >/dev/null 2>&1 || true
info "ok: --alias 生成的 profile 部署成独立实例（sample-app-pr-1），之后不指定版本也能卸载"

# 从没部署过的 profile 卸载：明确报「没有部署」，不是静默成功
code="$(curl -s -o /dev/null -w '%{http_code}' -H "authorization: Bearer $CYCLOPS_TOKEN" -H "content-type: application/json" \
  -X POST "$CYCLOPS_URL/api/deploy/deployments" -d '{"appId":"sample-app","environmentId":"local-k8s","profile":"never","action":"uninstall"}')"
[ "$code" = "409" ] || fail "卸载从没部署过的 profile 应该返回 409，实际 $code"
info "ok: 卸载从没部署过的 profile 返回 409"

# ── compose 应用 → local-docker ────────────────────────────────────────────
cyclops release --dir "$ROOT_DIR/apps/sample-app-compose" --version "$VERSION"
cyclops deploy --app sample-app-compose --env local-docker --profile uat
wait_for "compose 应用 HTTP 200" 60 http_ok http://127.0.0.1:18091
cyclops deploy --app sample-app-compose --env local-docker --profile uat --uninstall
[ -z "$(docker ps -aq --filter label=com.docker.compose.project=sample-app-compose-uat)" ] ||
  fail "卸载后容器还在"
info "ok: compose 应用已卸载"

info "阶段 2 通过"
