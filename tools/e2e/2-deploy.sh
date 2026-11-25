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

# ── helm 应用 → local-k8s ──────────────────────────────────────────────────
cyclops release --dir "$ROOT_DIR/apps/sample-app" --version "$VERSION" \
  --registry "$CYCLOPS_REGISTRY" --pull-registry "$CYCLOPS_REGISTRY_PULL" --plain-http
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

# ── compose 应用 → local-docker ────────────────────────────────────────────
cyclops release --dir "$ROOT_DIR/apps/sample-app-compose" --version "$VERSION"
cyclops deploy --app sample-app-compose --env local-docker --profile uat
wait_for "compose 应用 HTTP 200" 60 http_ok http://127.0.0.1:18091
cyclops deploy --app sample-app-compose --env local-docker --profile uat --uninstall
[ -z "$(docker ps -aq --filter label=com.docker.compose.project=sample-app-compose-uat)" ] ||
  fail "卸载后容器还在"
info "ok: compose 应用已卸载"

info "阶段 2 通过"
