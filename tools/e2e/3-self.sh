#!/bin/bash
# 阶段 3 验收：用 cyclops 部署 cyclops 自己的 UAT（仓库根目录的 .cyclops/）。
# 前提：cyclops-web 在运行（just dev-web），helm agent 在线（just e2e 1 会装）。
# SKIP_BUILD=1 跳过镜像构建（镜像已存在时）。
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

require_local_cluster
require_web
cyclops envs | grep -q "^local-k8s.*online" || fail "环境 local-k8s 不在线"

TAG="uat-local"
VERSION="0.1.0-uat.$(date +%s)"

if [ "${SKIP_BUILD:-}" != "1" ]; then
  info "构建 cyclops 镜像（admin standalone + db）……"
  (cd "$ROOT_DIR" &&
    BUILD_STANDALONE=true pnpm -s turbo build:ci --filter admin >/dev/null 2>&1 &&
    docker build -q -f apps/admin/Dockerfile -t "cyclops/admin:$TAG" . >/dev/null &&
    docker build -q -f packages/db/Dockerfile -t "cyclops/db:$TAG" . >/dev/null) ||
    fail "镜像构建失败"
  info "ok: 镜像 cyclops/admin:$TAG、cyclops/db:$TAG"
fi

# 清掉阶段 0 手工装的实例，保证这次是经 cyclops 部署出来的
if k get ns cyclops-uat >/dev/null 2>&1; then
  h uninstall cyclops -n cyclops-uat >/dev/null 2>&1 || true
  h uninstall cyclops-uat -n cyclops-uat >/dev/null 2>&1 || true
  k delete ns cyclops-uat --wait=true >/dev/null
fi

cyclops release --dir "$ROOT_DIR" --version "$VERSION" \
  --registry "$CYCLOPS_REGISTRY" --pull-registry "$CYCLOPS_REGISTRY_PULL" --plain-http \
  --set web.image.repository=cyclops/admin --set web.image.tag="$TAG" \
  --set db.image.repository=cyclops/db --set db.image.tag="$TAG"
cyclops deploy --app cyclops --env local-k8s --profile uat --version "$VERSION"

wait_for "cyclops-uat 的 web 就绪" 300 \
  k -n cyclops-uat wait --for=condition=Available deploy/cyclops-uat-web --timeout=1s

health="$(k -n cyclops-uat exec deploy/cyclops-uat-web -c web -- node -e \
  "fetch('http://127.0.0.1:3000/health').then(async r=>{console.log(r.status, await r.text())})")"
echo "$health" | grep -q '^200 ' || fail "/health 不是 200: $health"
info "ok: cyclops-uat /health → $health"

# 卸载再部署：postgres 的 PVC 会保留，密码必须沿用（chart 里 Secret 标了 keep），否则新实例连不上旧库
cyclops deploy --app cyclops --env local-k8s --profile uat --uninstall >/dev/null
cyclops deploy --app cyclops --env local-k8s --profile uat --version "$VERSION" >/dev/null
wait_for "卸载后重新部署，web 再次就绪" 300 \
  k -n cyclops-uat wait --for=condition=Available deploy/cyclops-uat-web --timeout=1s

info "阶段 3 通过：cyclops 已由 cyclops 部署到 local-k8s 的 cyclops-uat"
info "访问：kubectl --context $KUBE_CONTEXT -n cyclops-uat port-forward svc/cyclops-uat-web 3100:3000"
