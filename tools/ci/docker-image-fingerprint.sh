#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

if command -v sha256sum >/dev/null 2>&1; then
  sha256_cmd() {
    sha256sum "$@" | awk '{print $1}'
  }
else
  sha256_cmd() {
    shasum -a 256 "$@" | awk '{print $1}'
  }
fi

hash_stream() {
  if command -v sha256sum >/dev/null 2>&1; then
    # GNU/Linux
    sha256sum | awk '{print $1}'
  else
    # Perl/macOS
    shasum -a 256 | awk '{print $1}'
  fi
}

file_mode() {
  local path="$1"

  if stat -c '%a' "$path" >/dev/null 2>&1; then
    stat -c '%a' "$path"
  else
    stat -f '%Lp' "$path"
  fi
}

base_images_for() {
  local dockerfile="$1"

  awk 'toupper($1) == "FROM" { print $2 }' "$ROOT_DIR/$dockerfile"
}

append_base_images() {
  local manifest_file="$1"
  local dockerfile="$2"
  local image

  while IFS= read -r image; do
    [ -n "$image" ] || continue

    {
      printf 'base-image %s\n' "$image"
      docker buildx imagetools inspect "$image" --raw | hash_stream
      printf '\n'
    } >> "$manifest_file"
  done < <(base_images_for "$dockerfile")
}

append_path() {
  local manifest_file="$1"
  local path="$2"
  local absolute_path="$ROOT_DIR/$path"

  if [ ! -e "$absolute_path" ]; then
    echo "Required fingerprint input is missing: $path" >&2
    exit 1
  fi

  if [ -f "$absolute_path" ]; then
    {
      printf 'file %s %s\n' "$path" "$(file_mode "$absolute_path")"
      sha256_cmd "$absolute_path"
      printf '\n'
    } >> "$manifest_file"
    return
  fi

  if [ -d "$absolute_path" ]; then
    while IFS= read -r file; do
      local relative_file="${file#$ROOT_DIR/}"

      {
        if [ -L "$file" ]; then
          printf 'symlink %s %s\n' "$relative_file" "$(readlink "$file")"
        else
          printf 'file %s %s\n' "$relative_file" "$(file_mode "$file")"
          sha256_cmd "$file"
        fi
        printf '\n'
      } >> "$manifest_file"
    done < <(find "$absolute_path" \( -type f -o -type l \) -print | LC_ALL=C sort)
    return
  fi

  echo "Unsupported fingerprint input type: $path" >&2
  exit 1
}

fingerprint() {
  local dockerfile="$1"
  shift

  local manifest_file
  manifest_file="$(mktemp)"

  {
    printf 'docker-image-fingerprint-v1\n'
    printf 'dockerfile %s\n' "$dockerfile"
  } > "$manifest_file"

  append_base_images "$manifest_file" "$dockerfile"
  append_path "$manifest_file" "$dockerfile"

  local input
  for input in "$@"; do
    append_path "$manifest_file" "$input"
  done

  sha256_cmd "$manifest_file"
  rm -f "$manifest_file"
}

admin_sha="$(
  fingerprint \
    "apps/admin/Dockerfile" \
    "apps/admin/.next/standalone" \
    "apps/admin/.next/static" \
    "apps/admin/data"
)"

runner_sha="$(
  fingerprint \
    "apps/runner/Dockerfile" \
    "apps/runner/package.json" \
    "apps/runner/data" \
    "apps/runner/dist" \
    "packages/db/generated"
)"

db_sha="$(
  fingerprint \
    "packages/db/Dockerfile" \
    "packages/db/prisma" \
    "packages/db/prisma.config.ts" \
    "packages/db/package.json" \
    "packages/db/studio-proxy.ts"
)"

mqtt_sub_sha="$(
  fingerprint \
    "apps/mqtt-subscriber/Dockerfile" \
    "apps/mqtt-subscriber/package.json" \
    "apps/mqtt-subscriber/dist"
)"

mqtt_pub_sha="$(
  fingerprint \
    "apps/mqtt-producer/Dockerfile" \
    "apps/mqtt-producer/package.json" \
    "apps/mqtt-producer/dist"
)"

agent_sha="$(
  fingerprint \
    "apps/agent/Dockerfile" \
    "apps/agent/package.json" \
    "apps/agent/dist"
)"

cli_sha="$(
  fingerprint \
    "apps/cli/Dockerfile" \
    "apps/cli/package.json" \
    "apps/cli/dist"
)"

cluster_sha="$(
  fingerprint \
    "apps/sample-app-cluster/Dockerfile" \
    "apps/sample-app-cluster/.dockerignore" \
    "apps/sample-app-cluster/ansible.cfg" \
    "apps/sample-app-cluster/charts" \
    "apps/sample-app-cluster/docker-entrypoint.sh" \
    "apps/sample-app-cluster/inventories/z-aliyun-stage/group_vars/all/main.yaml" \
    "apps/sample-app-cluster/inventories/z-aliyun-stage/hosts" \
    "apps/sample-app-cluster/playbooks" \
    "apps/sample-app-cluster/python-requirements.txt" \
    "apps/sample-app-cluster/requirements.yaml" \
    "apps/sample-app-cluster/roles"
)"

aio_sha="$(
  fingerprint \
    "apps/aio/Dockerfile" \
    "apps/aio/package.json" \
    "apps/aio/dist" \
    "apps/aio/docker-entrypoint.sh" \
    "apps/aio/service"
)"

playground_sha="$(
  fingerprint \
    "apps/playground/Dockerfile" \
    "apps/playground/.next/standalone" \
    "apps/playground/.next/static"
)"

cat <<EOF
admin_sha=$admin_sha
runner_sha=$runner_sha
db_sha=$db_sha
cluster_sha=$cluster_sha
mqtt_sub_sha=$mqtt_sub_sha
mqtt_pub_sha=$mqtt_pub_sha
agent_sha=$agent_sha
cli_sha=$cli_sha
aio_sha=$aio_sha
playground_sha=$playground_sha
EOF
