#!/bin/bash
# 阶段 0 验收：本地依赖可用，本地 K8s 可用。
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

require_local_cluster
info "ok: 本地 K8s（context=$KUBE_CONTEXT）"

# 本机共用的服务已经在跑就直接用，没有的由仓库根目录的 docker-compose.yaml 起
"$ROOT_DIR/tools/dev/dev-services.sh" up >/dev/null
wait_for "postgres（库 $CYCLOPS_WT_DB_NAME）" 60 psql_local "$CYCLOPS_WT_DB_NAME" -tAc "select 1"
wait_for "redis" 30 port_open 6379
wait_for "registry" 30 http_ok "http://$CYCLOPS_REGISTRY/v2/"
wait_for "emqx" 60 http_ok "http://localhost:18083/status"

# broker 必须拒绝匿名连接（账号密码由 cyclops-web 校验，在阶段 1 里验证）
if docker run --rm eclipse-mosquitto:2 mosquitto_pub -h host.docker.internal -t cyclops/e2e -m x >/dev/null 2>&1; then
  fail "EMQX 接受了匿名连接"
fi
info "ok: emqx 拒绝匿名连接"

info "阶段 0 通过"
