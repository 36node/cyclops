# =============================================
# Cyclops Agent
# 一个镜像两种模式：helm（集群内）和 compose（docker 主机，挂载 docker.sock）。
# 需要先执行 turbo build，生成 apps/agent/dist。
#
# helm / kubectl / docker CLI 从官方工具镜像复制，不在构建时下载。
# 基础镜像用多架构的官方 node（harbor 的 common/node 只有 amd64，
# 工具二进制的架构必须和基础镜像一致）。
# =============================================

ARG NODE_IMAGE=node:22-alpine
ARG HELM_IMAGE=alpine/helm:3.19.0
ARG KUBECTL_IMAGE=alpine/kubectl:1.34.2
ARG DOCKER_CLI_IMAGE=docker:29-cli

FROM ${HELM_IMAGE} AS helm
FROM ${KUBECTL_IMAGE} AS kubectl
FROM ${DOCKER_CLI_IMAGE} AS docker-cli

FROM ${NODE_IMAGE} AS runner

WORKDIR /app

ENV NODE_ENV=production

COPY --from=helm /usr/bin/helm /usr/local/bin/helm
COPY --from=kubectl /usr/local/bin/kubectl /usr/local/bin/kubectl
COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker-cli /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 --ingroup nodejs appuser && \
    mkdir -p /var/lib/cyclops-agent && \
    chown -R appuser:nodejs /var/lib/cyclops-agent

COPY apps/agent/package.json ./package.json
COPY apps/agent/dist ./dist

RUN chown -R appuser:nodejs /app

# helm 模式以非 root 运行；compose 模式要访问 docker.sock，由 compose.yaml 指定 root
USER appuser

ENTRYPOINT ["node", "dist/index.js"]
