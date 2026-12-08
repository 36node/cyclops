# =============================================
# Cyclops Gateway：观测数据网关（ADR-0002 第 7 条）
# 需要先执行 turbo build，生成 apps/gateway/dist。
# =============================================

FROM node:22-alpine AS runner

LABEL org.opencontainers.image.source="https://github.com/36node/cyclops" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.description="Cyclops 观测数据网关：校验 agent 凭证、写上集群标签，再写入 Prometheus / Loki"

WORKDIR /app

ENV NODE_ENV=production

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 --ingroup nodejs appuser

COPY apps/gateway/package.json ./package.json
COPY apps/gateway/dist ./dist

RUN chown -R appuser:nodejs /app

USER appuser

EXPOSE 9096

ENTRYPOINT ["node", "dist/index.js"]
