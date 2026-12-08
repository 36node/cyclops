#!/bin/bash
# 阶段 1 验收：agent 上线，直接通过 MQTT 下发指令能部署 / 卸载，agent 掉线后显示离线。
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

require_local_cluster
bash "$E2E_DIR/0-env.sh" >/dev/null
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

client() { (cd "$ROOT_DIR/apps/agent" && pnpm -s exec tsx scripts/e2e-client.ts "$@"); }

install_agents

client presence $LOCAL_ENV online 90
info "ok: agent 在线"

# ── helm ───────────────────────────────────────────────────────────────────
helm package "$E2E_DIR/fixtures/hello" -d "$TMP" >/dev/null
helm push "$TMP/hello-0.1.0.tgz" "oci://$CYCLOPS_REGISTRY/charts" --plain-http >/dev/null 2>&1
cat >"$TMP/helm-target.json" <<JSON
{
  "type": "helm",
  "release": "e2e-hello",
  "namespace": "e2e-hello",
  "chart": { "ref": "oci://$CYCLOPS_REGISTRY_PULL/charts/hello", "version": "0.1.0" },
  "values": { "replicas": 2 }
}
JSON
client send $LOCAL_ENV deploy "$TMP/helm-target.json" >/dev/null
wait_for "helm 应用 2 个副本就绪" 120 k -n e2e-hello wait --for=condition=Available deploy/e2e-hello --timeout=1s

echo '{"type":"helm","release":"e2e-hello","namespace":"e2e-hello"}' >"$TMP/helm-ref.json"
client send $LOCAL_ENV status "$TMP/helm-ref.json" >"$TMP/out.json"
grep -q '"ready":2,"desired":2' "$TMP/out.json" || fail "status 快照不是 2/2: $(cat "$TMP/out.json")"
info "ok: helm 状态快照 2/2"

# 服务级操作：实例明细、日志、describe、重启、扩缩容、CronJob 暂停
pod="$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); w=[w for w in d["snapshot"]["workloads"] if w["kind"]=="Deployment"][0]; print(w["instances"][0]["name"])' "$TMP/out.json")"
[ -n "$pod" ] || fail "状态快照里没有实例明细"
T='{"type":"helm","release":"e2e-hello","namespace":"e2e-hello"}'
echo "{\"target\":$T,\"service\":\"e2e-hello\",\"tail\":20}" >"$TMP/h-logs.json"
client send $LOCAL_ENV logs "$TMP/h-logs.json" 2>"$TMP/logs.txt" >/dev/null
grep -q "\[$pod\]" "$TMP/logs.txt" || fail "helm 服务日志里没有实例 $pod 的行: $(head -3 "$TMP/logs.txt")"
echo "{\"target\":$T,\"instance\":\"$pod\"}" >"$TMP/h-desc.json"
client send $LOCAL_ENV describe "$TMP/h-desc.json" | grep -q "Namespace:" || fail "helm describe 输出不对"
echo "{\"target\":$T,\"service\":\"e2e-hello\",\"replicas\":1}" >"$TMP/h-scale.json"
client send $LOCAL_ENV scale "$TMP/h-scale.json" >/dev/null
[ "$(k -n e2e-hello get deploy e2e-hello -o jsonpath='{.spec.replicas}')" = "1" ] || fail "扩缩容没有生效"
echo "{\"target\":$T,\"service\":\"e2e-hello\"}" >"$TMP/h-svc.json"
client send $LOCAL_ENV restart "$TMP/h-svc.json" >/dev/null
k -n e2e-hello get deploy e2e-hello -o jsonpath='{.spec.template.metadata.annotations}' | grep -q restartedAt || fail "重启没有生效"
echo "{\"target\":$T,\"service\":\"e2e-hello-job\",\"suspended\":true}" >"$TMP/h-suspend.json"
client send $LOCAL_ENV suspend "$TMP/h-suspend.json" | grep -q '"suspended":true' || fail "CronJob 暂停后快照里不是 suspended"
[ "$(k -n e2e-hello get cronjob e2e-hello-job -o jsonpath='{.spec.suspend}')" = "true" ] || fail "CronJob 暂停没有生效"
info "ok: helm 实例明细、日志、describe、扩缩容、重启、CronJob 暂停"

# 不属于这个 release 的资源不能操作
echo "{\"target\":$T,\"service\":\"cyclops-agent\"}" >"$TMP/h-bad.json"
if client send $LOCAL_ENV restart "$TMP/h-bad.json" >/dev/null 2>&1; then
  fail "helm agent 允许操作不属于目标的服务"
fi
info "ok: 不属于目标的服务被拒绝"

# 协议里没有的类型必须被拒绝
echo '{"type":"compose","project":"e2e-hello","compose":"services: {}\n"}' >"$TMP/unknown-target.json"
if client send $LOCAL_ENV deploy "$TMP/unknown-target.json" >"$TMP/out.json" 2>/dev/null; then
  fail "agent 接受了不认识的目标类型"
fi
info "ok: 不认识的目标类型被拒绝"

client send $LOCAL_ENV uninstall "$TMP/helm-ref.json" >/dev/null
if h status e2e-hello -n e2e-hello >/dev/null 2>&1; then fail "helm 卸载后 release 还在"; fi
k delete ns e2e-hello --wait=false >/dev/null 2>&1 || true
info "ok: helm 卸载"

# ── 离线检测 ───────────────────────────────────────────────────────────────
# 缩到 0 并强制删除 Pod：agent 来不及正常下线，靠遗嘱消息变成离线
k -n "$AGENT_NS" scale deploy/cyclops-agent --replicas=0 >/dev/null
k -n "$AGENT_NS" delete pod -l app.kubernetes.io/name=cyclops-agent --grace-period=0 --force >/dev/null 2>&1 || true
client presence $LOCAL_ENV offline 90
info "ok: agent 停掉后显示离线"
k -n "$AGENT_NS" scale deploy/cyclops-agent --replicas=1 >/dev/null
client presence $LOCAL_ENV online 90

info "阶段 1 通过"
