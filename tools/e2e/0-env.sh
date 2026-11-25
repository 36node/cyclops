#!/bin/bash
# 阶段 0 验收：本地依赖可用，本地 K8s 可用。
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

require_local_cluster
info "ok: 本地 K8s（context=$KUBE_CONTEXT）"

compose_dev up -d postgres redis emqx registry >/dev/null 2>&1
wait_for "postgres" 60 compose_dev exec -T postgres pg_isready -U postgres -d cyclops
wait_for "redis" 30 compose_dev exec -T redis redis-cli ping
wait_for "registry" 30 http_ok "http://$CYCLOPS_REGISTRY/v2/"
wait_for "emqx" 60 compose_dev exec -T emqx emqx ctl status

# broker 必须拒绝匿名连接
if docker run --rm eclipse-mosquitto:2 mosquitto_pub -h host.docker.internal -t cyclops/e2e -m x >/dev/null 2>&1; then
  fail "EMQX 接受了匿名连接"
fi
docker run --rm eclipse-mosquitto:2 mosquitto_pub -h host.docker.internal \
  -u "$MQTT_USERNAME" -P "$MQTT_PASSWORD" -t cyclops/e2e -m x >/dev/null 2>&1 ||
  fail "EMQX 账号密码连接失败"
info "ok: emqx 拒绝匿名、接受账号密码"

info "阶段 0 通过"
