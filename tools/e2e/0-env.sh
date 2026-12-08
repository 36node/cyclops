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

# broker 必须拒绝不是 cyclops 签的 token（agent 走的 WebSocket 端口；共用的 broker 的 TCP 端口可能不认证）
[ "$(client login anonymous not-a-token)" = "rejected" ] || fail "EMQX 接受了没有 token 的连接"
info "ok: emqx 拒绝没有 token 的连接"

info "阶段 0 通过"
