#!/bin/bash
# e2e 脚本公共函数。所有 K8s 和 docker（本地依赖、镜像构建）操作都固定在本机 OrbStack 上，
# 防止误操作到其他 kube context（如线上集群）。

set -euo pipefail

E2E_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$E2E_DIR/../.." && pwd)"
export ROOT_DIR
# 这个 worktree 的库名、端口、agent namespace 和集群 id（主目录是默认值），见 tools/dev/worktree.sh
# shellcheck source=tools/dev/worktree.sh
source "$ROOT_DIR/tools/dev/worktree.sh"
export LOCAL_ENV="$CYCLOPS_WT_ENV_ID"
export AGENT_NS="$CYCLOPS_WT_AGENT_NAMESPACE"
export PORT="${PORT:-$CYCLOPS_WT_PORT}"

export KUBE_CONTEXT="orbstack"
export DOCKER_CONTEXT="orbstack"
export CYCLOPS_REGISTRY="${CYCLOPS_REGISTRY:-localhost:5001}"
# MQTT：e2e-client 和 cyclops-web 一样从 .env 读 broker 地址、JWT 密钥和 topic 前缀（ADR-0008）
export DATABASE_URL="$CYCLOPS_WT_DATABASE_URL"
export REDIS_URL="${REDIS_URL:-redis://localhost:6379}"

info() { echo -e "\033[0;32m[e2e]\033[0m $*"; }
fail() { echo -e "\033[0;31m[e2e] FAIL:\033[0m $*" >&2; exit 1; }

k() { kubectl --context "$KUBE_CONTEXT" "$@"; }
h() { helm --kube-context "$KUBE_CONTEXT" "$@"; }

port_open() { nc -z 127.0.0.1 "$1"; }

# 本机的 Postgres（共用的或 compose 起的都一样），在容器里访问，宿主机不用装客户端
# psql_local <库名> <psql 参数...>
psql_local() {
  docker run --rm -i postgres:18 psql -v ON_ERROR_STOP=1 \
    "postgresql://postgres:123456@host.docker.internal:5432/$1" "${@:2}"
}

# 导出这个 worktree 的库
pg_dump_local() {
  docker run --rm postgres:18 pg_dump \
    "postgresql://postgres:123456@host.docker.internal:5432/$CYCLOPS_WT_DB_NAME" "$@"
}

# 本机 9090 端口上的 Prometheus 容器（共用的或 compose 起的）
prometheus_container() { docker ps -q --filter publish=9090 | head -1; }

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

# ── cyclops-web ────────────────────────────────────────────────────────────
export CYCLOPS_URL="${CYCLOPS_URL:-http://localhost:$PORT}"
# 仅本机开发用的全局部署 API token
export CI_RUNNER_API_TOKEN="${CI_RUNNER_API_TOKEN:-cyclops-local-dev-token-0000}"
export CYCLOPS_TOKEN="$CI_RUNNER_API_TOKEN"
export CYCLOPS_DEPLOY_ENABLED=true
# gateway 回调 cyclops-web 校验 agent 凭证时带的 token，和 env.example 里的默认值一致
export GATEWAY_AUTH_TOKEN="${GATEWAY_AUTH_TOKEN:-${MQTT_AUTH_HOOK_TOKEN:-cyclops-local-dev-mqtt-hook-0000}}"
export CYCLOPS_AUTH_MODE="${CYCLOPS_AUTH_MODE:-local}"

cyclops() { (cd "$ROOT_DIR/apps/cli" && pnpm -s exec tsx src/index.ts "$@"); }

# 直接通过 MQTT 和 agent 交互的 cyclops 侧客户端（apps/agent/scripts/e2e-client.ts），读 .env
client() {
  (cd "$ROOT_DIR/apps/agent" && NODE_OPTIONS="--require dotenv/config" pnpm -s exec tsx scripts/e2e-client.ts "$@")
}

# 这个 worktree 的 MQTT topic 前缀（.env 里 just setup 写的那一段）
export MQTT_ROOT="$CYCLOPS_WT_TOPIC_ROOT"

# 读 .env 里的一个变量（和 cyclops-web 读到的一样），没有时为空。只交给命令用，不要打印
env_value() {
  (cd "$ROOT_DIR/apps/agent" && node -e \
    'require("dotenv").config({ quiet: true }); process.stdout.write(process.env[process.argv[1]] ?? "")' "$1")
}

# 带全局 token 调 cyclops 的 API
api() {
  curl -s -H "authorization: Bearer $CYCLOPS_TOKEN" -H "content-type: application/json" "$@"
}

require_web() {
  http_ok "$CYCLOPS_URL/hello" ||
    fail "cyclops-web 没有运行：先执行 just dev-web（$CYCLOPS_URL）"
}

# ── agent ──────────────────────────────────────────────────────────────────
# 集群里访问宿主机上的 EMQX / registry 用的地址。agent 走 MQTT over WebSocket，
# 和真实环境经 ingress 接入的方式一致
export AGENT_MQTT_URL="${AGENT_MQTT_URL:-ws://host.docker.internal:8083/mqtt}"
export CYCLOPS_REGISTRY_PULL="${CYCLOPS_REGISTRY_PULL:-host.docker.internal:5001}"
export AGENT_IMAGE="${AGENT_IMAGE:-cyclops/agent:dev}"
E2E_STATE_DIR="${TMPDIR:-/tmp}/cyclops-e2e${CYCLOPS_WT_NAME:+-$CYCLOPS_WT_NAME}"

json_field() { python3 -c 'import json,sys; print(json.load(sys.stdin)["credential"][sys.argv[1]])' "$1"; }

# 登记集群并拿到 agent 的 MQTT 密码（已存在就重新签发），密码存到本机临时目录供后面重启 agent 用
# ensure_environment <集群 id>
ensure_environment() {
  local id="$1" response
  mkdir -p "$E2E_STATE_DIR"
  response="$(api -X POST "$CYCLOPS_URL/api/deploy/environments" -d "{\"id\":\"$id\"}")"
  if echo "$response" | grep -q "ENVIRONMENT_EXISTS"; then
    response="$(api -X POST "$CYCLOPS_URL/api/deploy/environments/$id/credential")"
  fi
  echo "$response" | json_field password >"$E2E_STATE_DIR/$id.password" ||
    fail "登记集群 $id 失败: $response"
}

agent_password() { cat "$E2E_STATE_DIR/$1.password"; }

# 观测数据：AGENT_GATEWAY_URL 不为空时，agent 开本地转发并带上 Alloy（just e2e 5 用）
export AGENT_GATEWAY_URL="${AGENT_GATEWAY_URL:-}"
export PROMETHEUS_URL="${PROMETHEUS_URL:-http://127.0.0.1:9090}"
export LOKI_URL="${LOKI_URL:-http://127.0.0.1:3100}"

build_agent_image() {
  (cd "$ROOT_DIR" && pnpm -s --filter agent build >/dev/null &&
    docker build -q -f apps/agent/Dockerfile -t "$AGENT_IMAGE" . >/dev/null)
  info "ok: agent 镜像 $AGENT_IMAGE"
}

# 第二个集群：只登记、拿凭证，不装 agent。用来验证「一个集群不能冒充另一个集群」
export OTHER_ENV="e2e-other"

# 在本地 K8s 装这个 worktree 的 agent（集群 $LOCAL_ENV，namespace $AGENT_NS），并登记第二个集群
install_agents() {
  require_web
  build_agent_image
  ensure_environment "$LOCAL_ENV"
  ensure_environment "$OTHER_ENV"
  h upgrade --install cyclops-agent "$ROOT_DIR/infra/helm/cyclops" \
    -n "$AGENT_NS" --create-namespace \
    --set controlPlane.enabled=false \
    --set agent.enabled=true \
    --set agent.envId="$LOCAL_ENV" \
    --set agent.image.repository="${AGENT_IMAGE%:*}" --set agent.image.tag="${AGENT_IMAGE##*:}" \
    --set agent.image.pullPolicy=Never \
    --set agent.mqtt.url="$AGENT_MQTT_URL" \
    --set agent.mqtt.password="$(agent_password "$LOCAL_ENV")" \
    --set agent.cyclopsUrl="http://host.docker.internal:$PORT" \
    --set agent.registry.plainHttp=true \
    --set agent.gateway.url="$AGENT_GATEWAY_URL" \
    --set agent.alloy.enabled="$([ -n "$AGENT_GATEWAY_URL" ] && echo true || echo false)" >/dev/null
  # 镜像 tag 不变时也要用上新构建的镜像
  k -n "$AGENT_NS" rollout restart deploy/cyclops-agent >/dev/null
  k -n "$AGENT_NS" rollout status deploy/cyclops-agent --timeout=120s >/dev/null
  info "ok: agent 已安装"
}

# Named deploy endpoints take a short-lived personal token from this local worktree database.
local_token() {
  pnpm --dir "$ROOT_DIR/services" -s exec tsx "$E2E_DIR/personal-token.ts" "$@"
}

issue_personal_token() {
  local issued
  case "$CYCLOPS_URL" in
    http://localhost:*|http://127.0.0.1:*) ;;
    *) fail "只能为本地 Cyclops 启用 E2E 个人令牌" ;;
  esac
  issued="$(local_token issue "$@")"
  IFS=$'\t' read -r E2E_TOKEN_ID E2E_PERSONAL_TOKEN <<<"$issued"
  [ -n "$E2E_TOKEN_ID" ] && [ -n "$E2E_PERSONAL_TOKEN" ] || fail "签发本地个人令牌失败"
}
revoke_personal_token() {
  [ -z "${E2E_TOKEN_ID:-}" ] || local_token revoke "$E2E_TOKEN_ID"
}
named_cyclops() { CYCLOPS_TOKEN="$E2E_PERSONAL_TOKEN" cyclops "$@"; }

publish_chart() {
  local directory="$1" version="$2" artifact="$3"
  helm package "$directory" --version "$version" --app-version "$version" -d "$artifact" >/dev/null
  helm push "$artifact/"*-"$version.tgz" "oci://$CYCLOPS_REGISTRY/charts" --plain-http >/dev/null 2>&1
}
