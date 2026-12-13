#!/bin/bash

# Manage local development services.
# Usage:
#   tools/dev/dev-services.sh up
#   tools/dev/dev-services.sh down
#   tools/dev/dev-services.sh reset

set -euo pipefail

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

print_info()    { echo -e "${GREEN}[INFO]${NC} $1"; }
print_warning() { echo -e "${YELLOW}[WARNING]${NC} $1"; }
print_error()   { echo -e "${RED}[ERROR]${NC} $1"; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"

compose() {
  (cd "$ROOT_DIR" && docker compose -f docker-compose.yaml "$@")
}

# shellcheck source=tools/dev/worktree.sh
source "$ROOT_DIR/tools/dev/worktree.sh"

require_docker_compose() {
  if ! docker compose version &> /dev/null; then
    print_error "Docker Compose is not available. Please install Docker Desktop or Docker Compose."
    exit 1
  fi
}

port_open() { nc -z 127.0.0.1 "$1" &> /dev/null; }

# 本机的 Postgres（不论是共用的还是 compose 起的），在容器里用 psql 访问，宿主机不用装客户端
psql_local() {
  docker run --rm -i postgres:18 psql -v ON_ERROR_STOP=1 \
    "postgresql://postgres:123456@host.docker.internal:5432/${1}" "${@:2}"
}

wait_for_port() {
  local name="$1" port="$2"
  for i in $(seq 1 60); do
    if port_open "$port"; then
      return 0
    fi
    sleep 1
  done
  print_error "$name（端口 $port）没有在 60 秒内就绪"
  return 1
}

wait_for_postgres() {
  for i in $(seq 1 60); do
    if psql_local postgres -tAc "select 1" &> /dev/null; then
      return 0
    fi
    sleep 1
  done
  print_error "Postgres 没有在 60 秒内就绪"
  return 1
}

# 这个 worktree 的库：不存在就建，再应用 migrations
ensure_database() {
  local db="$CYCLOPS_WT_DB_NAME"
  if [ -z "$(psql_local postgres -tAc "select 1 from pg_database where datname = '$db'")" ]; then
    print_info "创建数据库 $db"
    psql_local postgres -c "create database \"$db\"" > /dev/null
  fi
  print_info "应用 migrations 到 $db"
  # 以前 db push 出来、和 0_init 一致的库会自动 baseline；不一致时 migrate-deploy.mjs 报出差异
  if ! (cd "$ROOT_DIR" && DATABASE_URL="$CYCLOPS_WT_DATABASE_URL" pnpm -s db:migrate); then
    print_error "$db 没能按 migrations 升级（原因见上）。数据不用保留的话，删掉这个库（drop database \"$db\"）再执行 just services-up"
    return 1
  fi
}

# 服务名:探测端口。端口已经被本机别的服务（共用的一套）占着，就不起 compose 里的这个
SHARED_SERVICES=(postgres:5432 redis:6379 emqx:8083 prometheus:9090 loki:3100)

start_services() {
  local to_start=(registry) entry name port
  for entry in "${SHARED_SERVICES[@]}"; do
    name="${entry%%:*}"
    port="${entry##*:}"
    if port_open "$port" && [ -z "$(compose ps -q --status running "$name" 2> /dev/null)" ]; then
      print_info "$name：使用本机已有的服务（端口 $port）"
    else
      to_start+=("$name")
    fi
  done

  print_info "启动 ${to_start[*]}"
  compose up -d "${to_start[@]}"

  for entry in "${SHARED_SERVICES[@]}"; do
    wait_for_port "${entry%%:*}" "${entry##*:}"
  done
  wait_for_port registry 5001
  wait_for_postgres
  ensure_database

  print_info "本地依赖已就绪（${CYCLOPS_WT_NAME:-主目录}：库 ${CYCLOPS_WT_DB_NAME}，Web 端口 ${CYCLOPS_WT_PORT}）"
}

stop_services() {
  print_info "Stopping development services..."
  compose down
}

reset_services() {
  print_warning "Resetting development services and deleting Docker volumes..."
  compose down -v
  start_services
}

usage() {
  echo "Usage: tools/dev/dev-services.sh {up|down|reset}"
}

main() {
  require_docker_compose

  case "${1:-up}" in
    up)
      start_services
      ;;
    down)
      stop_services
      ;;
    reset)
      reset_services
      ;;
    help|--help|-h)
      usage
      ;;
    *)
      print_error "Unknown command: $1"
      usage
      exit 1
      ;;
  esac
}

main "$@"
