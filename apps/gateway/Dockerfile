# =============================================
# Cyclops Gateway：观测数据网关（ADR-0002 第 7 条）
# 需要先执行 turbo build，生成 apps/gateway/dist。
# =============================================

# 用 Alpine 自带的 nodejs 包，不用 node 官方镜像（125MB 的静态二进制，还带着 npm、yarn）。
# Node 的大版本跟着 Alpine 分支走：3.23 是 Node 24，和 mise.toml 一致。
FROM alpine:3.23 AS runner

LABEL org.opencontainers.image.source="https://github.com/36node/cyclops" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.description="Cyclops 观测数据网关：校验 agent 凭证、写上集群标签，再写入 Prometheus / Loki"

WORKDIR /app

ENV NODE_ENV=production

RUN apk add --no-cache nodejs && \
    addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 --ingroup nodejs appuser && \
    chown appuser:nodejs /app

COPY --chown=appuser:nodejs apps/gateway/package.json ./package.json
COPY --chown=appuser:nodejs apps/gateway/dist ./dist

USER appuser

EXPOSE 9096

ENTRYPOINT ["node", "dist/index.js"]
