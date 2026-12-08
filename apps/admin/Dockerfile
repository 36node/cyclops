# ===========================================
# Admin Application Dockerfile
# 用于 Next.js standalone 模式的生产镜像。镜像里同时带着同步数据库 schema 的 prisma（/app/db），
# chart 用同一个镜像跑 initContainer：workingDir /app/db，执行 node_modules/.bin/prisma db push
# ===========================================

# ── prisma：只装 CLI 和 prisma.config.ts 要的 dotenv，版本取自 packages/db/package.json ──
FROM node:22-alpine3.23 AS prisma

WORKDIR /db

COPY packages/db/package.json /tmp/db-package.json
RUN node -e ' \
      const p = require("/tmp/db-package.json"); \
      const deps = { ...p.dependencies, ...p.devDependencies }; \
      for (const name of ["prisma", "dotenv"]) { \
        if (!deps[name]) throw new Error(`packages/db/package.json 里没有 ${name}`); \
        console.log(`${name}@${deps[name]}`); \
      }' > /tmp/db-deps && \
    npm install --no-save --no-audit --no-fund $(cat /tmp/db-deps) && \
    npm cache clean --force

COPY packages/db/prisma ./prisma
COPY packages/db/prisma.config.ts ./prisma.config.ts

# ── 运行镜像 ──
FROM node:22-alpine3.23 AS runner

LABEL org.opencontainers.image.source="https://github.com/36node/cyclops" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.description="Cyclops 管理后台（带同步数据库 schema 的 prisma）"

WORKDIR /app

# 设置生产环境变量
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV __NEXT_PROCESSED_ENV=true
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# 创建非 root 用户
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# 复制 standalone 构建产物
# 注意：需要在 CI 中先执行 pnpm build，生成 standalone 输出
COPY --chown=nextjs:nodejs apps/admin/.next/standalone ./
COPY --chown=nextjs:nodejs apps/admin/.next/static ./apps/admin/.next/static
COPY --chown=nextjs:nodejs apps/admin/data ./apps/admin/data
COPY --chown=nextjs:nodejs --from=prisma /db ./db

USER nextjs

EXPOSE 3000

# Container fallback healthcheck. For Kubernetes, prefer `/hello` as the
# livenessProbe and `/health` as the readinessProbe so dependency outages remove
# the pod from traffic without forcing a restart.
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

CMD ["node", "apps/admin/server.js"]
