#!/bin/bash
# e2e 脚本公共函数。所有 K8s / docker 操作都固定在本机 OrbStack 上，
# 防止误操作到其他 kube context（如线上集群）。

set -euo pipefail

E2E_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$E2E_DIR/../.." && pwd)"
export ROOT_DIR

export KUBE_CONTEXT="orbstack"
export DOCKER_CONTEXT="orbstack"
export CYCLOPS_REGISTRY="${CYCLOPS_REGISTRY:-localhost:5001}"
export MQTT_USERNAME="${MQTT_USERNAME:-cyclops}"
export MQTT_PASSWORD="${MQTT_PASSWORD:-cyclops-dev-mqtt}"
export MQTT_BROKER_URL="${MQTT_BROKER_URL:-mqtt://localhost:1883}"
export DATABASE_URL="${DATABASE_URL:-postgresql://postgres:123456@localhost:5432/cyclops?schema=public}"
export REDIS_URL="${REDIS_URL:-redis://localhost:6379}"

info() { echo -e "\033[0;32m[e2e]\033[0m $*"; }
fail() { echo -e "\033[0;31m[e2e] FAIL:\033[0m $*" >&2; exit 1; }

k() { kubectl --context "$KUBE_CONTEXT" "$@"; }
h() { helm --kube-context "$KUBE_CONTEXT" "$@"; }

compose_dev() {
  (cd "$ROOT_DIR" && docker compose --project-directory "$ROOT_DIR" -p cyclops-dev -f infra/docker/compose.dev.yaml "$@")
}

require_local_cluster() {
  local server
  server="$(kubectl config view -o jsonpath="{.clusters[?(@.name==\"$KUBE_CONTEXT\")].cluster.server}")"
  case "$server" in
    https://127.0.0.1:*|https://localhost:*|https://k8s.orb.local*) ;;
    *) fail "kube context '$KUBE_CONTEXT' 不是本机集群（server=$server），拒绝执行" ;;
  esac
  k get nodes >/dev/null || fail "本地 K8s 不可用：先在 OrbStack 里启用 Kubernetes"
}

# wait_for <描述> <超时秒> <命令...>
wait_for() {
  local desc="$1" timeout="$2"
  shift 2
  local i
  for ((i = 0; i < timeout; i++)); do
    if "$@" >/dev/null 2>&1; then
      info "ok: $desc"
      return 0
    fi
    sleep 1
  done
  fail "超时（${timeout}s）: $desc"
}

http_ok() { [ "$(curl -s -o /dev/null -w '%{http_code}' "$1")" = "200" ]; }

# ── agent ──────────────────────────────────────────────────────────────────
# 集群和容器里访问宿主机上的 EMQX / registry 用的地址
export AGENT_MQTT_URL="${AGENT_MQTT_URL:-mqtt://host.docker.internal:1883}"
export CYCLOPS_REGISTRY_PULL="${CYCLOPS_REGISTRY_PULL:-host.docker.internal:5001}"
export AGENT_IMAGE="${AGENT_IMAGE:-cyclops/agent:dev}"

agent_compose() {
  CYCLOPS_AGENT_IMAGE="$AGENT_IMAGE" CYCLOPS_ENV_ID=local-docker \
    MQTT_BROKER_URL="$AGENT_MQTT_URL" \
    docker compose -f "$ROOT_DIR/apps/agent/compose.yaml" "$@"
}

build_agent_image() {
  (cd "$ROOT_DIR" && pnpm -s --filter agent build >/dev/null &&
    docker build -q -f apps/agent/Dockerfile -t "$AGENT_IMAGE" . >/dev/null)
  info "ok: agent 镜像 $AGENT_IMAGE"
}

# 在本地 K8s（环境 local-k8s）和本地 docker（环境 local-docker）各装一个 agent
install_agents() {
  build_agent_image
  h upgrade --install cyclops-agent "$ROOT_DIR/apps/agent/chart" \
    -n cyclops-agent --create-namespace \
    --set envId=local-k8s \
    --set image.repository="${AGENT_IMAGE%:*}" --set image.tag="${AGENT_IMAGE##*:}" \
    --set image.pullPolicy=Never \
    --set mqtt.url="$AGENT_MQTT_URL" \
    --set mqtt.username="$MQTT_USERNAME" --set mqtt.password="$MQTT_PASSWORD" \
    --set registry.plainHttp=true >/dev/null
  # 镜像 tag 不变时也要用上新构建的镜像
  k -n cyclops-agent rollout restart deploy/cyclops-agent >/dev/null
  k -n cyclops-agent rollout status deploy/cyclops-agent --timeout=120s >/dev/null
  agent_compose up -d --force-recreate >/dev/null 2>&1
  info "ok: 两个 agent 已安装"
}

# ── cyclops-web ────────────────────────────────────────────────────────────
export CYCLOPS_URL="${CYCLOPS_URL:-http://localhost:3000}"
# 仅本机开发用的部署 API token
export CI_RUNNER_API_TOKEN="${CI_RUNNER_API_TOKEN:-cyclops-local-dev-token-0000}"
export CYCLOPS_TOKEN="$CI_RUNNER_API_TOKEN"
export CYCLOPS_DEPLOY_ENABLED=true
export CYCLOPS_AUTH_MODE="${CYCLOPS_AUTH_MODE:-local}"

cyclops() { (cd "$ROOT_DIR/apps/cli" && pnpm -s exec tsx src/index.ts "$@"); }

require_web() {
  http_ok "$CYCLOPS_URL/hello" ||
    fail "cyclops-web 没有运行：先执行 just dev-web（$CYCLOPS_URL）"
}
