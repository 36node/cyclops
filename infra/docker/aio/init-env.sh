#!/usr/bin/env bash
# 生成单机部署（compose.yaml）用的 .env：密钥全部随机生成，不用默认值。
#   ./init-env.sh > .env
# 只在第一次部署时执行。数据库密码写进了 postgres 的数据卷，之后再生成一份会连不上旧数据库。
set -euo pipefail

command -v openssl >/dev/null || {
  echo "需要 openssl" >&2
  exit 1
}

random() {
  openssl rand -hex "$1"
}

# 登录页用它加密密码；写成一行，换行用 \n 表示（admin 读取时还原）
private_key="$(openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 2>/dev/null | awk '{printf "%s\\n", $0}')"

cat <<EOF
# cyclops 单机部署的配置，由 init-env.sh 生成。不要提交到代码库。

# 镜像版本（Docker Hub 上的 36node/cyclops-admin、36node/cyclops-gateway），默认 latest
# CYCLOPS_VERSION=
# GATEWAY_VERSION=

# 对外端口
# WEB_PORT=3000
# MQTT_WS_PORT=8083
# GATEWAY_PORT=9096

# 监控页面查询的 Prometheus / Loki
# PROMETHEUS_ENDPOINT=http://prometheus:9090
# LOKI_ENDPOINT=http://loki:3100

# 启用 gateway（--profile gateway）时：agent 转来的指标和日志写到哪里
# PROMETHEUS_REMOTE_WRITE_URL=http://prometheus:9090/api/v1/write
# LOKI_PUSH_URL=http://loki:3100/loki/api/v1/push

# 管理员账号 admin 的密码
LOCAL_PASSWORD=$(random 8)

POSTGRES_PASSWORD=$(random 16)
MQTT_PASSWORD=$(random 16)
MQTT_AUTH_HOOK_TOKEN=$(random 24)
CI_RUNNER_API_TOKEN=$(random 24)
STARGATE_JWT_SECRET=$(random 24)
PASSWORD_RSA_PRIVATE_KEY="$private_key"
EOF
