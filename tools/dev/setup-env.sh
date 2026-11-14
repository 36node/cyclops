#!/bin/bash

# Setup .env symlinks for all apps and selected packages.
# Links root .env into each apps/{app}/.env and packages/{pkg}/.env.
# Usage: tools/dev/setup-env.sh

set -e

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

print_info()    { echo -e "${GREEN}[INFO]${NC} $1"; }
print_warning() { echo -e "${YELLOW}[WARNING]${NC} $1"; }
print_error()   { echo -e "${RED}[ERROR]${NC} $1"; }

ROOT_ENV=".env"
ROOT_ENV_EXAMPLE=".env.example"

if [ ! -f "$ROOT_ENV" ]; then
  if [ -f "$ROOT_ENV_EXAMPLE" ]; then
    cp "$ROOT_ENV_EXAMPLE" "$ROOT_ENV"
    print_info "Created '$ROOT_ENV' from '$ROOT_ENV_EXAMPLE'. Please review and fill in actual values."
  else
    print_error "Neither '$ROOT_ENV' nor '$ROOT_ENV_EXAMPLE' found."
    exit 1
  fi
fi

dirs=()
# 只给 Node 单元建软链；apps/sample-app-cluster 这类非 Node 单元没有 package.json
for dir in apps/*/; do
  [ -f "${dir}package.json" ] && dirs+=("${dir%/}")
done

packages=(packages/db services services/scripts)
for pkg in "${packages[@]}"; do
  [ -d "$pkg" ] && dirs+=("$pkg")
done

if [ ${#dirs[@]} -eq 0 ]; then
  print_warning "No target directories found"
  exit 0
fi

print_info "Linking root .env..."

for dir in "${dirs[@]}"; do
  link="$dir/.env"
  depth=$(echo "$dir" | tr '/' '\n' | wc -l | tr -d ' ')
  target=$(printf '../%.0s' $(seq 1 "$depth"))".env"

  if [ -L "$link" ]; then
    if [ "$(readlink "$link")" = "$target" ]; then
      print_info "  ✓ $link -> $target (already exists)"
      continue
    fi
    # 目录搬迁后旧软链的层级不对，重建
    rm "$link"
  fi

  if [ -f "$link" ]; then
    print_warning "  ⚠ $link is a real file, skipping (remove it manually to replace with a symlink)"
    continue
  fi

  ln -s "$target" "$link"
  print_info "  ✓ $link -> $target (created)"
done

print_info "Done!"
