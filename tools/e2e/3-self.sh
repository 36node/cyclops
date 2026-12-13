#!/bin/bash
# 阶段 3 验收：用 cyclops 部署 cyclops 自己的 UAT（按应用名称部署）。
# 前提：cyclops-web 在运行（just dev-web），helm agent 在线（just e2e 1 会装）。
# SKIP_BUILD=1 跳过镜像构建（镜像已存在时）。
# UAT 实例不自带 postgres / redis / emqx，接本机共用的那一套（和 cyclops-web 用的同一套），
# 用自己的库和 topic 前缀。跑完卸载、删库；E2E_KEEP=1 时留着，方便手工看。
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

require_local_cluster
require_web
cyclops clusters | grep -q "^$LOCAL_ENV.*online" || fail "集群 $LOCAL_ENV 不在线"

TAG="uat-local"
VERSION="0.1.0-uat.$(date +%s)"
UAT_DB="$CYCLOPS_WT_DB_NAME-uat"
UAT_ROOT="$CYCLOPS_WT_TOPIC_ROOT-uat"
MQTT_JWT_SECRET="${MQTT_JWT_SECRET:-$(env_value MQTT_JWT_SECRET)}"
[ -n "$MQTT_JWT_SECRET" ] || fail ".env 里没有 MQTT_JWT_SECRET（填本机 EMQX 用的 JWT 密钥，见 env.example）"

if [ "${SKIP_BUILD:-}" != "1" ]; then
  info "构建 cyclops 镜像（admin standalone，带 prisma）……"
  (cd "$ROOT_DIR" &&
    BUILD_STANDALONE=true pnpm -s turbo build:ci --filter admin >/dev/null 2>&1 &&
    docker build -q -f apps/admin/Dockerfile -t "cyclops/admin:$TAG" . >/dev/null) ||
    fail "镜像构建失败"
  info "ok: 镜像 cyclops/admin:$TAG"
fi

APP="self-e2e-$(date +%s)"
APP_ARGS=(--cluster "$LOCAL_ENV" --namespace "$APP" --name "$APP")
CHART="oci://$CYCLOPS_REGISTRY_PULL/charts/cyclops-chart"
TMP="$(mktemp -d)"
issue_personal_token
cleanup() {
  rm -r "$TMP"
  if [ "${E2E_KEEP:-}" = "1" ]; then
    info "E2E_KEEP=1：$APP 和库 $UAT_DB 留着"
    info "访问：kubectl --context $KUBE_CONTEXT -n $APP port-forward svc/$APP-web 3900:3000"
  else
    named_cyclops deploy "${APP_ARGS[@]}" --action delete >/dev/null 2>&1 || true
    k delete namespace "$APP" --ignore-not-found --wait=false >/dev/null
    psql_local postgres -qc "drop database if exists \"$UAT_DB\" with (force)" >/dev/null
  fi
  revoke_personal_token
}
trap cleanup EXIT
psql_local postgres -qc "create database \"$UAT_DB\"" >/dev/null
publish_chart "$ROOT_DIR/infra/helm/cyclops" "$VERSION" "$TMP"

# 填了 externalUrl，chart 就不再部署自带的实例。地址从集群里访问宿主机；JWT 密钥要和本机 EMQX 配置的一致
deploy_self() {
  named_cyclops deploy "${APP_ARGS[@]}" --chart "$CHART" --chart-version "$VERSION" \
    --set web.image.repository=cyclops/admin --set web.image.tag="$TAG" \
    --set web.image.pullPolicy=Never \
    --set postgres.externalUrl="postgresql://postgres:123456@host.docker.internal:5432/$UAT_DB?schema=public" \
    --set redis.externalUrl="redis://host.docker.internal:6379" \
    --set emqx.externalUrl="$AGENT_MQTT_URL" \
    --set emqx.jwtSecret="$MQTT_JWT_SECRET" --set emqx.topicRoot="$UAT_ROOT" >/dev/null
}
deploy_self

wait_for "cyclops-uat 的 web 就绪" 300 \
  k -n "$APP" wait --for=condition=Available "deploy/$APP-web" --timeout=1s
k -n "$APP" get deploy,statefulset -o name | grep -qE 'postgres|redis|emqx' &&
  fail "cyclops-uat 自己起了 postgres / redis / emqx，应该接共用的"

health="$(k -n "$APP" exec "deploy/$APP-web" -c web -- node -e \
  "fetch('http://127.0.0.1:3000/health').then(async r=>{console.log(r.status, await r.text())})")"
echo "$health" | grep -q '^200 ' || fail "/health 不是 200: $health"
info "ok: cyclops-uat /health → $health（库 $UAT_DB）"

# UAT 的 web 用自己签的 JWT 连上本机 EMQX、在自己的 topic 前缀下完成订阅才算通
uat_web_connected() {
  # 先取完整输出再匹配：管道里用 grep -q 会提前关闭管道，在 pipefail 下被当成失败
  local emqx clients
  emqx="$(docker ps -q --filter publish=8083 | head -1)"
  [ -n "$emqx" ] || return 1
  clients="$(docker exec "$emqx" emqx ctl clients list 2>/dev/null || true)"
  [[ "$clients" == *"$UAT_ROOT-web-"*subscriptions=4* ]]
}
wait_for "cyclops-uat 的 web 连上本机 EMQX 并完成 4 个订阅（topic 前缀 $UAT_ROOT）" 120 uat_web_connected

# 卸载再部署：库里已有 schema 和数据，同步 schema 和启动都要照常通过
named_cyclops deploy "${APP_ARGS[@]}" --action delete >/dev/null
deploy_self
wait_for "卸载后重新部署，web 再次就绪" 300 \
  k -n "$APP" wait --for=condition=Available "deploy/$APP-web" --timeout=1s

info "阶段 3 通过：cyclops 已由 cyclops 部署到 $LOCAL_ENV 的 $APP"
