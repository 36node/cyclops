# =============================================
# Cyclops CLI
# 给应用仓库的 CI 用：读取 .cyclops/，打包 chart 推到 OCI registry，发布版本并部署。
# 需要先执行 turbo build，生成 apps/cli/dist。
#
#   docker run --rm -v "$PWD:/work" -e CYCLOPS_URL -e CYCLOPS_TOKEN \
#     harbor.36node.com/cyclops/cli release --version "$GIT_SHA" --registry harbor.36node.com/cyclops
# =============================================

FROM alpine/helm:3.19.0 AS helm

FROM node:22-alpine AS runner

ENV NODE_ENV=production

COPY --from=helm /usr/bin/helm /usr/local/bin/helm
COPY apps/cli/package.json /app/package.json
COPY apps/cli/dist /app/dist

# 应用仓库挂载到 /work
WORKDIR /work

ENTRYPOINT ["node", "/app/dist/index.js"]
