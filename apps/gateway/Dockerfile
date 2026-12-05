# =============================================
# Cyclops Gateway：观测数据网关（ADR-0002 第 7 条）
# 需要先执行 turbo build，生成 apps/gateway/dist。
# =============================================

FROM node:22-alpine AS runner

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
