#!/bin/bash

# Wait for MongoDB and initialize a local single-node replica set.
# Usage:
#   scripts/setup-mongodb-replicaset.sh compose [service-name]
#   scripts/setup-mongodb-replicaset.sh docker <container-name>

set -euo pipefail

GREEN='\033[0;32m'
RED='\033[0;31m'
NC='\033[0m'

print_info()  { echo -e "${GREEN}[INFO]${NC} $1"; }
print_error() { echo -e "${RED}[ERROR]${NC} $1"; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

MODE="${1:-compose}"
TARGET="${2:-mongodb}"
RETRIES="${MONGO_READY_RETRIES:-60}"

mongo() {
  case "$MODE" in
    compose)
      (cd "$ROOT_DIR" && docker compose exec -T "$TARGET" mongosh --quiet "$@")
      ;;
    docker)
      docker exec -i "$TARGET" mongosh --quiet "$@"
      ;;
    *)
      print_error "Unknown mode: $MODE"
      echo "Usage: scripts/setup-mongodb-replicaset.sh {compose [service-name]|docker <container-name>}"
      exit 1
      ;;
  esac
}

print_mongo_logs() {
  case "$MODE" in
    compose)
      (cd "$ROOT_DIR" && docker compose logs "$TARGET" || true)
      ;;
    docker)
      docker logs "$TARGET" || true
      ;;
  esac
}

wait_for_mongo() {
  print_info "Waiting for MongoDB to accept connections..."

  for i in $(seq 1 "$RETRIES"); do
    if mongo --eval 'db.adminCommand({ ping: 1 }).ok' &> /dev/null; then
      print_info "MongoDB is accepting connections."
      return 0
    fi

    if [ "$i" -eq "$RETRIES" ]; then
      print_error "MongoDB did not become ready in time."
      print_mongo_logs
      return 1
    fi

    sleep 1
  done
}

init_mongo_replicaset() {
  print_info "Ensuring MongoDB replica set rs0 is initialized..."

  mongo <<'MONGOSH'
try {
  const status = rs.status();
  if (status.ok === 1) {
    print("Replica set already initialized.");
    quit(0);
  }
} catch (error) {
  const message = error.message || String(error);
  const isNotInitialized =
    error.code === 94 ||
    error.codeName === "NotYetInitialized" ||
    message.includes("no replset config has been received") ||
    message.includes("not yet initialized");

  if (!isNotInitialized) {
    throw error;
  }
}

rs.initiate({
  _id: "rs0",
  members: [{ _id: 0, host: "localhost:27017" }],
});
print("Replica set initiated.");
MONGOSH
}

wait_for_mongo_primary() {
  print_info "Waiting for MongoDB replica set primary..."

  for i in $(seq 1 "$RETRIES"); do
    state="$(mongo --eval 'rs.status().myState' 2> /dev/null | tr -d '\r' || true)"
    if [ "$state" = "1" ]; then
      print_info "MongoDB replica set primary is ready."
      return 0
    fi

    if [ "$i" -eq "$RETRIES" ]; then
      print_error "MongoDB replica set primary did not become ready in time."
      print_mongo_logs
      return 1
    fi

    sleep 1
  done
}

wait_for_mongo
init_mongo_replicaset
wait_for_mongo_primary
