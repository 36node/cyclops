# ===========================================
# Admin Application Dockerfile
# 用于 Next.js standalone 模式的生产镜像。镜像里同时带着执行 SQL migrations 用的东西（/app/db）：
# schema、Prisma 的 schema engine 二进制和 migrate-deploy.mjs，不带 Prisma CLI。
# chart 用同一个镜像跑 initContainer：workingDir /app/db，执行 node migrate-deploy.mjs
# ===========================================

# ── schema-engine：只取 Prisma 的 schema engine 二进制，版本取自 packages/db/package.json 的 prisma ──
# 完整的 Prisma CLI 约 250MB，执行 migrations 只用得到这个 20MB 出头的二进制（packages/db/migrate-deploy.mjs）
# 这个阶段只是借 npm 下载二进制，用哪个版本的 node 镜像都行；Alpine 版本要和运行镜像一致（二进制按 musl 和 openssl 版本选）
FROM node:24-alpine3.23 AS schema-engine

WORKDIR /db

COPY packages/db/package.json /tmp/db-package.json
RUN version="$(node -e ' \
      const p = require("/tmp/db-package.json"); \
      const version = { ...p.dependencies, ...p.devDependencies }.prisma; \
      if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) throw new Error(`packages/db/package.json 里的 prisma 要写成确切的版本，现在是 ${version}`); \
      console.log(version)')" && \
    cd /tmp && \
    npm install --no-save --no-audit --no-fund "@prisma/engines@${version}" && \
    set -- node_modules/@prisma/engines/schema-engine-* && \
    if [ "$#" -ne 1 ] || [ ! -f "$1" ]; then echo "应该正好有一个 schema engine 二进制，实际是：$*" >&2; exit 1; fi && \
    cp "$1" /db/schema-engine && \
    /db/schema-engine --version && \
    rm -rf /tmp/node_modules && npm cache clean --force

COPY packages/db/prisma ./prisma
# 0_init 的 schema 快照：migrate-deploy.mjs 据此判断 push 出来的旧库能不能自动 baseline
COPY packages/db/baseline ./baseline
COPY packages/db/migrate-deploy.mjs ./migrate-deploy.mjs
COPY packages/db/schema-push.mjs ./schema-push.mjs

# ── standalone：整理 Next.js 的 standalone 产物 ──
# 注意：需要先在镜像外执行 pnpm build（BUILD_STANDALONE=true），生成 standalone 输出
FROM alpine:3.23 AS standalone

WORKDIR /app

COPY apps/admin/.next/standalone ./

# 图片优化在运行时关掉了（packages/next-config 的 images.unoptimized），图片都是提交前压好的。
# Next 仍然会把 sharp 和它按平台分的预编译包（每套约 17MB）收进 standalone，这里整个删掉，
# 再清掉指向已删目录的软链接。
RUN rm -rf node_modules/.pnpm/sharp@* node_modules/.pnpm/@img+* && \
    find /app/node_modules -type l ! -exec test -e {} \; \
      \( -name 'sharp' -o -name 'sharp-*' -o -name 'colour' \) -delete

# ── 运行镜像 ──
# 用 Alpine 自带的 nodejs 包，不用 node 官方镜像：官方镜像里的 node 是 125MB 的静态二进制，还带着
# npm、yarn 和头文件，运行时都用不到。Node 的大版本跟着 Alpine 分支走（3.23 是 Node 24）。
# icu-data-full 不能省：没有它 Intl 只有英文，界面里 toLocaleString("zh-CN") 在服务端会渲染成英文日期。
FROM alpine:3.23 AS runner

LABEL org.opencontainers.image.source="https://github.com/36node/cyclops" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.description="Cyclops 管理后台（带执行 SQL migrations 的脚本）"

WORKDIR /app

# 设置生产环境变量
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV __NEXT_PROCESSED_ENV=true
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# 装 Node，创建非 root 用户
RUN apk add --no-cache nodejs icu-data-full && \
    addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# /app/db 很少变，放在前面，升级时这一层不用重新拉
COPY --chown=nextjs:nodejs --from=schema-engine /db ./db
COPY --chown=nextjs:nodejs --from=standalone /app ./
COPY --chown=nextjs:nodejs apps/admin/.next/static ./apps/admin/.next/static
COPY --chown=nextjs:nodejs apps/admin/data ./apps/admin/data

USER nextjs

EXPOSE 3000

# Container fallback healthcheck. For Kubernetes, prefer `/hello` as the
# livenessProbe and `/health` as the readinessProbe so dependency outages remove
# the pod from traffic without forcing a restart.
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

CMD ["node", "apps/admin/server.js"]
