#!/usr/bin/env bash

# 配置 GitHub Actions 用到的 secrets。
#
# 用法：
#   tools/ci/setup-github.sh           逐个设置下面清单里的 secret
#   tools/ci/setup-github.sh --check   只查看 GitHub 上哪些已配置、哪些缺失，不做修改
#   tools/ci/setup-github.sh --prune   设置完后，删除 GitHub 上不在清单里的 secret（逐个确认）
#
# 每个 secret 的值按以下顺序取：
#   1. 同名环境变量，例如 HARBOR_PASSWORD=xxx tools/ci/setup-github.sh
#   2. .github/.secrets 文件（已被 gitignore），每行 KEY=VALUE；多行值请用环境变量传入
#   3. 交互输入（不回显）；直接回车表示跳过，保留 GitHub 上的现有值
#
# 组织级 secret 对本仓库可见时算作已配置；在仓库级再设置同名 secret 会覆盖组织级的值。
# 注意：组织是 GitHub Free 时，组织级 secret 不会下发给私有仓库，必须在仓库级配置。
# 36node/cyclops 公开之前就是这种情况，所以本仓库的 secret 都配在仓库级。
#
# 目标仓库默认取 git remote origin，可用 REPO=owner/name 覆盖。
# 依赖：gh（已 gh auth login，且对仓库有 admin 权限）。

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SECRETS_FILE="$ROOT_DIR/.github/.secrets"

# 名称|说明。与 .github/workflows/*.yml 里的 secrets.* 保持一致；GITHUB_TOKEN 由 GitHub 自动提供。
SECRETS=(
  "HARBOR_USERNAME|harbor.36node.com 账号，需要 cyclops 项目的推送权限（ci.yml 推 PR、预发的镜像和 chart）"
  "HARBOR_PASSWORD|harbor.36node.com 密码或 robot token"
  "DOCKERHUB_USERNAME|Docker Hub 账号，需要 36node 组织的推送权限（release.yml 推正式发版的镜像和 chart）"
  "DOCKERHUB_TOKEN|Docker Hub 的 access token（读写）"
  "NPM_TOKEN|npm 的 automation token，需要 @36node scope 的发布权限（release.yml 发布 @36node/cyclops-cli）"
  "CYCLOPS_BASE_URL|负责 PR/UAT 部署的 Cyclops 控制端地址，例如 https://cyclops.example.com（ci.yml、pr-clean.yml）"
  "CYCLOPS_DEPLOY_TOKEN|应用 cyclops 在该控制端的部署 token（签发时勾选目标集群），用于发布、部署和清理（ci.yml、pr-clean.yml）"
  "FEISHU_APP_ID|飞书应用 App ID（CI 通知、PR 线程）"
  "FEISHU_APP_SECRET|飞书应用 App Secret"
  "FEISHU_CHAT_ID|接收通知的飞书群聊 ID"
)

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'
info() { echo -e "${GREEN}[INFO]${NC} $1"; }
warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
error() { echo -e "${RED}[ERROR]${NC} $1" >&2; }

MODE="set"
case "${1:-}" in
  "") ;;
  --check) MODE="check" ;;
  --prune) MODE="prune" ;;
  -h | --help)
    sed -n '3,17p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
    exit 0
    ;;
  *)
    error "未知参数：$1（可用 --check、--prune、--help）"
    exit 1
    ;;
esac

if ! command -v gh > /dev/null 2>&1; then
  error "需要 GitHub CLI（gh）：https://cli.github.com/"
  exit 1
fi
if ! gh auth status > /dev/null 2>&1; then
  error "gh 未登录，请先执行 gh auth login"
  exit 1
fi

REPO="${REPO:-$(cd "$ROOT_DIR" && gh repo view --json nameWithOwner -q .nameWithOwner)}"
info "目标仓库：$REPO"

# 仓库级 secret，以及组织级共享给本仓库的 secret（同名时仓库级优先）
remote_names="$(gh secret list --repo "$REPO" --json name -q '.[].name')"
org_names="$(gh api "repos/$REPO/actions/organization-secrets" --paginate -q '.secrets[].name' 2> /dev/null || true)"

# GitHub Free 的组织：组织级 secret 不会下发给私有仓库，workflow 里拿到的是空值
repo_private="$(gh api "repos/$REPO" -q .private)"
org_plan="$(gh api "orgs/${REPO%%/*}" -q .plan.name 2> /dev/null || echo unknown)"
if [ "$repo_private" = "true" ] && [ "$org_plan" = "free" ] && [ -n "$org_names" ]; then
  warn "组织是 free 套餐、仓库是私有的：组织级 secret 不会传给本仓库的 workflow，下面只按仓库级判断"
  org_names=""
fi

has_remote() {
  grep -qx "$1" <<< "$remote_names"
}

has_org() {
  grep -qx "$1" <<< "$org_names"
}

# 从 .github/.secrets 读取 KEY=VALUE，去掉值两端的引号
value_from_file() {
  local key="$1" line
  [ -f "$SECRETS_FILE" ] || return 1
  line="$(grep -E "^[[:space:]]*${key}[[:space:]]*=" "$SECRETS_FILE" | tail -n 1)" || return 1
  line="${line#*=}"
  line="${line#"${line%%[![:space:]]*}"}"
  line="${line%"${line##*[![:space:]]}"}"
  line="${line#\"}"
  line="${line%\"}"
  line="${line#\'}"
  line="${line%\'}"
  printf '%s' "$line"
}

if [ "$MODE" = "check" ]; then
  missing=0
  for entry in "${SECRETS[@]}"; do
    name="${entry%%|*}"
    if has_remote "$name"; then
      echo -e "  ${GREEN}✓${NC} $name"
    elif has_org "$name"; then
      echo -e "  ${GREEN}✓${NC} $name（组织级）"
    else
      echo -e "  ${RED}✗${NC} $name  —  ${entry#*|}"
      missing=$((missing + 1))
    fi
  done
  extra=()
  while IFS= read -r name; do
    [ -n "$name" ] || continue
    known=false
    for entry in "${SECRETS[@]}"; do
      [ "$name" = "${entry%%|*}" ] && known=true && break
    done
    $known || extra+=("$name")
  done <<< "$remote_names"
  if [ ${#extra[@]} -gt 0 ]; then
    warn "GitHub 上有不在清单里的 secret（workflow 没用到）：${extra[*]}"
  fi
  if [ "$missing" -eq 0 ]; then
    info "清单里的 secret 都已配置"
  else
    warn "缺少 $missing 个 secret"
  fi
  exit 0
fi

set_count=0
skip_count=0
for entry in "${SECRETS[@]}"; do
  name="${entry%%|*}"
  desc="${entry#*|}"
  value="${!name:-}"
  source="环境变量"

  if [ -z "$value" ] && value="$(value_from_file "$name")" && [ -n "$value" ]; then
    source=".github/.secrets"
  fi

  if [ -z "$value" ]; then
    status="未配置"
    if has_remote "$name"; then
      status="已配置，回车保留"
    elif has_org "$name"; then
      status="组织级已配置，回车沿用"
    fi
    echo
    echo "$name — $desc"
    read -r -s -p "  输入值（$status）：" value < /dev/tty
    echo
    source="输入"
  fi

  if [ -z "$value" ]; then
    warn "跳过 $name"
    skip_count=$((skip_count + 1))
    continue
  fi

  # gh secret set 不带 --body 时才从标准输入读值；写成 --body - 会把字面量 "-" 存成 secret
  printf '%s' "$value" | gh secret set "$name" --repo "$REPO" > /dev/null
  info "已设置 $name（来自$source）"
  set_count=$((set_count + 1))
done

if [ "$MODE" = "prune" ]; then
  while IFS= read -r name; do
    [ -n "$name" ] || continue
    known=false
    for entry in "${SECRETS[@]}"; do
      [ "$name" = "${entry%%|*}" ] && known=true && break
    done
    $known && continue
    read -r -p "删除不在清单里的 secret $name？[y/N] " answer < /dev/tty
    if [ "$answer" = "y" ] || [ "$answer" = "Y" ]; then
      gh secret delete "$name" --repo "$REPO"
      info "已删除 $name"
    fi
  done <<< "$remote_names"
fi

echo
info "完成：设置 $set_count 个，跳过 $skip_count 个。用 tools/ci/setup-github.sh --check 查看结果。"
warn "Turbo 远程缓存的 TURBO_API / TURBO_TOKEN / TURBO_TEAM 不是 GitHub secret，要预设在自托管 runner 的环境变量里。"
