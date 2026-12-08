# =============================================
# Cyclops Agent
# 跑在目标集群里，用 helm / kubectl 执行部署。
# 需要先执行 turbo build，生成 apps/agent/dist。
#
# helm / kubectl 从官方工具镜像复制，不在构建时下载。
# 基础镜像用多架构的官方 node（harbor 的 common/node 只有 amd64，
# 工具二进制的架构必须和基础镜像一致）。FROM 里直接写镜像名，不用 ARG：
# tools/ci/docker-image-fingerprint.sh 要解析它们来算指纹。
# =============================================

FROM alpine/helm:3.19.0 AS helm
FROM alpine/kubectl:1.34.2 AS kubectl

FROM node:22-alpine AS runner

LABEL org.opencontainers.image.source="https://github.com/36node/cyclops" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.description="Cyclops agent：在目标集群里执行 cyclops 下发的部署指令"

WORKDIR /app

ENV NODE_ENV=production

COPY --from=helm /usr/bin/helm /usr/local/bin/helm
COPY --from=kubectl /usr/local/bin/kubectl /usr/local/bin/kubectl

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 --ingroup nodejs appuser && \
    mkdir -p /var/lib/cyclops-agent && \
    chown -R appuser:nodejs /var/lib/cyclops-agent

COPY apps/agent/package.json ./package.json
COPY apps/agent/dist ./dist

RUN chown -R appuser:nodejs /app

USER appuser

ENTRYPOINT ["node", "dist/index.js"]
