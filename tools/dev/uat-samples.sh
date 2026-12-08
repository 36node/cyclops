#!/usr/bin/env bash
# 在已初始化的 Cyclops UAT 中创建或更新示例；CYCLOPS_TOKEN 是限定示例命名空间的个人令牌。
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
: "${CYCLOPS_URL:?请指定 UAT 地址}"
: "${CYCLOPS_TOKEN:?请指定 UAT 的个人令牌}"
UAT_SAMPLE_CHART_VERSION="${UAT_SAMPLE_CHART_VERSION:-0.1.0-uat.20261208.1}"
for sample in web replicas; do
  node "$ROOT_DIR/apps/cli/dist/index.js" apply \
    --cluster k8s-stage --namespace "uat-demo-$sample" --name "uat-demo-$sample" \
    --repository 36node/cyclops \
    --chart oci://harbor.36node.com/cyclops/charts/sample-app \
    --chart-version "$UAT_SAMPLE_CHART_VERSION" \
    --values-file "$ROOT_DIR/infra/uat/samples/$sample.json"
done
