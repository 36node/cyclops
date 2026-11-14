#!/usr/bin/env bash

# 在 z-aliyun-stage 集群上安装 / 升级 36node 组织的 runner scale set（arc-runners-36node）。
#
# 用法：
#   GITHUB_TOKEN=<token> TURBO_TOKEN=<token> infra/k8s/arc-runners-36node/install.sh
#   infra/k8s/arc-runners-36node/install.sh --dry-run   只渲染并做服务端校验，不改集群
#
# GITHUB_TOKEN：能在 36node 组织注册 self-hosted runner 的 token。classic PAT 需要 admin:org；
#               fine-grained token 需要组织权限 "Self-hosted runners: Read and write"。
# TURBO_TOKEN： Turbo 远程缓存（arc-runners/turborepo-remote-cache）的 token。
# 两个 secret 已存在时可以不传，脚本不会覆盖已有 secret。
#
# 环境变量 KUBE_CONTEXT 可覆盖目标集群（默认 z-aliyun-stage）。

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KUBE_CONTEXT="${KUBE_CONTEXT:-z-aliyun-stage}"
NAMESPACE="arc-runners"
RELEASE="arc-runners-36node"
CHART="oci://ghcr.io/actions/actions-runner-controller-charts/gha-runner-scale-set"
CHART_VERSION="0.14.0" # 与集群上的 controller（arc）版本一致
GITHUB_SECRET="arc-runners-36node-github"
TURBO_SECRET="arc-runners-36node-turbo"

DRY_RUN=false
[ "${1:-}" = "--dry-run" ] && DRY_RUN=true

kc() { kubectl --context "$KUBE_CONTEXT" -n "$NAMESPACE" "$@"; }

ensure_secret() {
  local name="$1" key="$2" value="$3" env_name="$4"
  if kc get secret "$name" > /dev/null 2>&1; then
    echo "secret $name 已存在，保留"
    return
  fi
  if [ -z "$value" ]; then
    if $DRY_RUN; then
      echo "secret $name 不存在（dry-run 跳过）；正式安装时需要设置 $env_name"
      return
    fi
    echo "secret $name 不存在，请设置环境变量 $env_name" >&2
    exit 1
  fi
  if $DRY_RUN; then
    echo "将创建 secret $name（dry-run 跳过）"
    return
  fi
  kc create secret generic "$name" --from-literal="$key=$value" > /dev/null
  echo "已创建 secret $name"
}

echo "集群：$KUBE_CONTEXT / 命名空间：$NAMESPACE / release：$RELEASE"
kc get deploy -l app.kubernetes.io/part-of=gha-rs-controller > /dev/null

ensure_secret "$GITHUB_SECRET" github_token "${GITHUB_TOKEN:-}" GITHUB_TOKEN
ensure_secret "$TURBO_SECRET" token "${TURBO_TOKEN:-}" TURBO_TOKEN

helm_args=(
  upgrade --install "$RELEASE" "$CHART"
  --version "$CHART_VERSION"
  --kube-context "$KUBE_CONTEXT"
  --namespace "$NAMESPACE"
  --values "$SCRIPT_DIR/values.yaml"
)

if $DRY_RUN; then
  helm "${helm_args[@]}" --dry-run=server > /dev/null
  echo "dry-run 通过：渲染和服务端校验都没有问题"
  exit 0
fi

helm "${helm_args[@]}" --wait
kc get autoscalingrunnerset "$RELEASE"
echo "完成。workflow 里使用 runs-on: $RELEASE；可在 https://github.com/organizations/36node/settings/actions/runners 查看。"
