#!/bin/bash
# 阶段 1 验收：两种 agent 上线，直接通过 MQTT 下发指令能部署 / 卸载，agent 掉线后显示离线。
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

require_local_cluster
bash "$E2E_DIR/0-env.sh" >/dev/null
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

client() { (cd "$ROOT_DIR/apps/agent" && pnpm -s exec tsx scripts/e2e-client.ts "$@"); }

install_agents

client presence local-k8s online 90
info "ok: helm agent 在线"
client presence local-docker online 90
info "ok: compose agent 在线"

# ── compose ────────────────────────────────────────────────────────────────
cat >"$TMP/compose-target.json" <<JSON
{
  "type": "compose",
  "project": "e2e-hello",
  "compose": "services:\n  web:\n    image: nginx:alpine\n    ports:\n      - \"127.0.0.1:\${HELLO_PORT}:80\"\n",
  "env": { "HELLO_PORT": "18090" }
}
JSON
client send local-docker deploy "$TMP/compose-target.json" >"$TMP/out.json"
grep -q '"installed":true' "$TMP/out.json" || fail "compose 部署结果里没有运行中的服务"
wait_for "compose 应用 HTTP 200" 30 http_ok http://127.0.0.1:18090

echo '{"type":"compose","project":"e2e-hello"}' >"$TMP/compose-ref.json"

# 服务级操作：日志、describe、重启、停止 / 启动
echo '{"target":{"type":"compose","project":"e2e-hello"},"service":"web","tail":20}' >"$TMP/c-logs.json"
client send local-docker logs "$TMP/c-logs.json" 2>"$TMP/logs.txt" >/dev/null
grep -q "nginx" "$TMP/logs.txt" || fail "compose 日志里没有 nginx 的输出: $(cat "$TMP/logs.txt")"
echo '{"target":{"type":"compose","project":"e2e-hello"},"instance":"e2e-hello-web-1"}' >"$TMP/c-desc.json"
client send local-docker describe "$TMP/c-desc.json" | grep -q "Image:     nginx:alpine" || fail "compose describe 输出不对"
echo '{"target":{"type":"compose","project":"e2e-hello"},"service":"web"}' >"$TMP/c-svc.json"
client send local-docker restart "$TMP/c-svc.json" >/dev/null
echo '{"target":{"type":"compose","project":"e2e-hello"},"service":"web","replicas":0}' >"$TMP/c-stop.json"
client send local-docker scale "$TMP/c-stop.json" | grep -q '"ready":0,"desired":1' || fail "compose 停止后状态不是 0/1"
echo '{"target":{"type":"compose","project":"e2e-hello"},"service":"web","replicas":1}' >"$TMP/c-start.json"
client send local-docker scale "$TMP/c-start.json" >/dev/null
wait_for "compose 服务启动后 HTTP 200" 30 http_ok http://127.0.0.1:18090
info "ok: compose 日志、describe、重启、停止 / 启动"

# 不属于这个应用的容器不能操作（agent 自己的容器）
echo '{"target":{"type":"compose","project":"e2e-hello"},"instance":"cyclops-agent-agent-1"}' >"$TMP/c-bad.json"
if client send local-docker describe "$TMP/c-bad.json" >"$TMP/out.json" 2>/dev/null; then
  fail "compose agent 允许操作不属于目标的容器"
fi
info "ok: 不属于目标的实例被拒绝"

client send local-docker uninstall "$TMP/compose-ref.json" >/dev/null
[ -z "$(docker ps -q --filter label=com.docker.compose.project=e2e-hello)" ] || fail "compose 卸载后容器还在"
info "ok: compose 卸载"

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
client send local-k8s deploy "$TMP/helm-target.json" >/dev/null
wait_for "helm 应用 2 个副本就绪" 120 k -n e2e-hello wait --for=condition=Available deploy/e2e-hello --timeout=1s

echo '{"type":"helm","release":"e2e-hello","namespace":"e2e-hello"}' >"$TMP/helm-ref.json"
client send local-k8s status "$TMP/helm-ref.json" >"$TMP/out.json"
grep -q '"ready":2,"desired":2' "$TMP/out.json" || fail "status 快照不是 2/2: $(cat "$TMP/out.json")"
info "ok: helm 状态快照 2/2"

# 服务级操作：实例明细、日志、describe、重启、扩缩容、CronJob 暂停
pod="$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); w=[w for w in d["snapshot"]["workloads"] if w["kind"]=="Deployment"][0]; print(w["instances"][0]["name"])' "$TMP/out.json")"
[ -n "$pod" ] || fail "状态快照里没有实例明细"
T='{"type":"helm","release":"e2e-hello","namespace":"e2e-hello"}'
echo "{\"target\":$T,\"service\":\"e2e-hello\",\"tail\":20}" >"$TMP/h-logs.json"
client send local-k8s logs "$TMP/h-logs.json" 2>"$TMP/logs.txt" >/dev/null
grep -q "\[$pod\]" "$TMP/logs.txt" || fail "helm 服务日志里没有实例 $pod 的行: $(head -3 "$TMP/logs.txt")"
echo "{\"target\":$T,\"instance\":\"$pod\"}" >"$TMP/h-desc.json"
client send local-k8s describe "$TMP/h-desc.json" | grep -q "Namespace:" || fail "helm describe 输出不对"
echo "{\"target\":$T,\"service\":\"e2e-hello\",\"replicas\":1}" >"$TMP/h-scale.json"
client send local-k8s scale "$TMP/h-scale.json" >/dev/null
[ "$(k -n e2e-hello get deploy e2e-hello -o jsonpath='{.spec.replicas}')" = "1" ] || fail "扩缩容没有生效"
echo "{\"target\":$T,\"service\":\"e2e-hello\"}" >"$TMP/h-svc.json"
client send local-k8s restart "$TMP/h-svc.json" >/dev/null
k -n e2e-hello get deploy e2e-hello -o jsonpath='{.spec.template.metadata.annotations}' | grep -q restartedAt || fail "重启没有生效"
echo "{\"target\":$T,\"service\":\"e2e-hello-job\",\"suspended\":true}" >"$TMP/h-suspend.json"
client send local-k8s suspend "$TMP/h-suspend.json" | grep -q '"suspended":true' || fail "CronJob 暂停后快照里不是 suspended"
[ "$(k -n e2e-hello get cronjob e2e-hello-job -o jsonpath='{.spec.suspend}')" = "true" ] || fail "CronJob 暂停没有生效"
info "ok: helm 实例明细、日志、describe、扩缩容、重启、CronJob 暂停"

# 不属于这个 release 的资源不能操作
echo "{\"target\":$T,\"service\":\"cyclops-agent\"}" >"$TMP/h-bad.json"
if client send local-k8s restart "$TMP/h-bad.json" >/dev/null 2>&1; then
  fail "helm agent 允许操作不属于目标的服务"
fi
info "ok: 不属于目标的服务被拒绝"

# 类型不匹配的指令必须被拒绝
if client send local-k8s deploy "$TMP/compose-target.json" >"$TMP/out.json" 2>/dev/null; then
  fail "helm agent 接受了 compose 目标"
fi
grep -q '"rejected":true' "$TMP/out.json" || fail "类型不匹配没有返回 rejected"
info "ok: 类型不匹配被拒绝"

client send local-k8s uninstall "$TMP/helm-ref.json" >/dev/null
if h status e2e-hello -n e2e-hello >/dev/null 2>&1; then fail "helm 卸载后 release 还在"; fi
k delete ns e2e-hello --wait=false >/dev/null 2>&1 || true
info "ok: helm 卸载"

# ── 离线检测（强杀，走遗嘱消息）─────────────────────────────────────────────
docker kill cyclops-agent-agent-1 >/dev/null
client presence local-docker offline 90
info "ok: compose agent 被强杀后显示离线"
agent_compose up -d >/dev/null 2>&1
client presence local-docker online 60

info "阶段 1 通过"
