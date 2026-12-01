#!/bin/bash
# 阶段 5 验收：观测数据通道（ADR-0002 第 7 条）。
# Alloy → 同环境的 agent → 网关 → Prometheus / Loki；网关按 agent 凭证强制写上 cluster 标签。
# 前提：cyclops-web 在运行（just dev-web）。
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

require_local_cluster
require_web
GATEWAY_IMAGE="cyclops/gateway:dev"
GATEWAY_NAME="cyclops-e2e-gateway"
GATEWAY_URL="http://127.0.0.1:9096"
export AGENT_GATEWAY_URL="http://host.docker.internal:9096"

compose_dev up -d prometheus loki >/dev/null 2>&1
wait_for "Prometheus 就绪" 60 http_ok "$PROMETHEUS_URL/-/ready"
wait_for "Loki 就绪" 120 http_ok "$LOKI_URL/ready"

# ── 网关 ────────────────────────────────────────────────────────────────────
(cd "$ROOT_DIR" && pnpm -s --filter gateway build >/dev/null &&
  docker build -q -f apps/gateway/Dockerfile -t "$GATEWAY_IMAGE" . >/dev/null) || fail "网关镜像构建失败"
docker rm -f "$GATEWAY_NAME" >/dev/null 2>&1 || true
# 端口绑在所有地址上：本机集群里的 Pod 和容器经 host.docker.internal 访问
docker run -d --name "$GATEWAY_NAME" -p 9096:9096 \
  -e CYCLOPS_AUTH_URL="http://host.docker.internal:3000/api/mqtt/auth" \
  -e CYCLOPS_AUTH_TOKEN="$MQTT_AUTH_HOOK_TOKEN" \
  -e PROMETHEUS_REMOTE_WRITE_URL="http://host.docker.internal:9091/api/v1/write" \
  -e LOKI_PUSH_URL="http://host.docker.internal:3101/loki/api/v1/push" \
  "$GATEWAY_IMAGE" >/dev/null
wait_for "网关就绪" 30 http_ok "$GATEWAY_URL/healthz"

# ── 两个环境各装 agent + Alloy ──────────────────────────────────────────────
install_agents
k -n cyclops-agent rollout status ds/cyclops-agent-alloy --timeout=180s >/dev/null
info "ok: 两个环境的 Alloy 已启动"

# prom_count <PromQL>：瞬时查询结果里的序列数
prom_count() {
  curl -s -G "$PROMETHEUS_URL/api/v1/query" --data-urlencode "query=$1" |
    python3 -c 'import json,sys; print(len(json.load(sys.stdin)["data"]["result"]))'
}
has_metric() { [ "$(prom_count "$1")" -gt 0 ]; }
# loki_count <LogQL>：最近 10 分钟匹配到的日志流个数
loki_count() {
  curl -s -G "$LOKI_URL/loki/api/v1/query_range" --data-urlencode "query=$1" \
    --data-urlencode "start=$(($(date +%s) - 600))000000000" --data-urlencode "limit=5" |
    python3 -c 'import json,sys; print(len(json.load(sys.stdin)["data"]["result"]))'
}
has_logs() { [ "$(loki_count "$1")" -gt 0 ]; }

for env in local-k8s local-docker; do
  wait_for "$env 的机器指标到了 Prometheus" 180 has_metric "node_cpu_seconds_total{cluster=\"$env\"}"
  wait_for "$env 的日志到了 Loki" 180 has_logs "{cluster=\"$env\"}"
done
wait_for "local-docker 的容器指标到了 Prometheus" 180 has_metric 'container_cpu_usage_seconds_total{cluster="local-docker"}'
# OrbStack 的 kubelet 在 /metrics/cadvisor 里只给机器级指标，没有容器级的（container_*），
# 所以这里只能确认 kubelet 这一路采集通了；容器级指标要在真实集群上确认
wait_for "local-k8s 的 kubelet 指标到了 Prometheus" 180 has_metric 'machine_cpu_cores{cluster="local-k8s"}'
[ "$(prom_count 'node_cpu_seconds_total{cluster=""}')" = "0" ] || fail "有不带环境标签的指标进了 Prometheus"

# ── 环境标签不能伪造 ────────────────────────────────────────────────────────
push() { (cd "$ROOT_DIR/apps/gateway" && pnpm -s exec tsx scripts/e2e-push.ts "$@"); }
DOCKER_PW="$(agent_password local-docker)"
METRIC="cyclops_e2e_spoof_$(date +%s)"
[ "$(push metric "$GATEWAY_URL" agent:local-docker "$DOCKER_PW" "$METRIC" local-k8s)" = "204" ] ||
  fail "用 local-docker 的凭证写指标没有成功"
wait_for "伪造的指标被记在发送方的环境下" 30 has_metric "$METRIC{cluster=\"local-docker\"}"
[ "$(prom_count "$METRIC{cluster=\"local-k8s\"}")" = "0" ] || fail "一个环境冒充另一个环境写入了指标"

JOB="e2e-spoof-$(date +%s)"
[ "$(push log "$GATEWAY_URL" agent:local-docker "$DOCKER_PW" "$JOB" local-k8s)" = "204" ] ||
  fail "用 local-docker 的凭证写日志没有成功"
wait_for "伪造的日志被记在发送方的环境下" 30 has_logs "{job=\"$JOB\", cluster=\"local-docker\"}"
[ "$(loki_count "{job=\"$JOB\", cluster=\"local-k8s\"}")" = "0" ] || fail "一个环境冒充另一个环境写入了日志"
info "ok: 环境标签由网关按凭证写入，不能伪造"

# ── 凭证 ────────────────────────────────────────────────────────────────────
[ "$(push metric "$GATEWAY_URL" agent:local-docker wrong-password x local-docker)" = "401" ] ||
  fail "错误的密码没有被拒绝"
[ "$(push metric "$GATEWAY_URL" agent:no-such-env whatever x local-docker)" = "401" ] ||
  fail "没登记的环境没有被拒绝"
[ "$(push metric "$GATEWAY_URL" "$MQTT_USERNAME" "$MQTT_PASSWORD" x local-docker)" = "401" ] ||
  fail "cyclops 的服务账号不应该能写数据"
info "ok: 错误的凭证、没登记的环境、服务账号都写不进去"

# ── 上游中断期间不丢数据 ────────────────────────────────────────────────────
compose_dev stop prometheus >/dev/null 2>&1
STOPPED_AT="$(date +%s)"
code="$(push metric "$GATEWAY_URL" agent:local-docker "$DOCKER_PW" x local-docker)"
[ "$code" = "502" ] || fail "Prometheus 停掉时网关返回了 $code（应该是 502，采集端才会重试）"
sleep 75
compose_dev start prometheus >/dev/null 2>&1
STARTED_AT="$(date +%s)"
wait_for "Prometheus 恢复" 60 http_ok "$PROMETHEUS_URL/-/ready"
# 中断期间（至少两个采集周期）的样本应该在恢复后由 Alloy 补发
backfilled() {
  local count
  count="$(curl -s -G "$PROMETHEUS_URL/api/v1/query_range" \
    --data-urlencode "query=node_load1{cluster=\"$1\"}" \
    --data-urlencode "start=$((STOPPED_AT + 10))" --data-urlencode "end=$((STARTED_AT - 10))" \
    --data-urlencode "step=5" |
    python3 -c 'import json,sys; r=json.load(sys.stdin)["data"]["result"]; print(len(r[0]["values"]) if r else 0)')"
  [ "$count" -gt 0 ]
}
for env in local-k8s local-docker; do
  wait_for "$env 在 Prometheus 中断期间的样本补上了" 180 backfilled "$env"
done

info "阶段 5（观测数据通道）通过"
