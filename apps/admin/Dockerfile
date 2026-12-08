# ===========================================
# Admin Application Dockerfile
# 用于 Next.js standalone 模式的生产镜像。镜像里同时带着同步数据库 schema 用的东西（/app/db）：
# schema、Prisma 的 schema engine 二进制和 schema-push.mjs，不带 Prisma CLI。
# chart 用同一个镜像跑 initContainer：workingDir /app/db，执行 node schema-push.mjs
# ===========================================

# ── schema-engine：只取 Prisma 的 schema engine 二进制，版本取自 packages/db/package.json 的 prisma ──
# 完整的 Prisma CLI 约 250MB，同步 schema 只用得到这个 20MB 出头的二进制（packages/db/schema-push.mjs）
# 这个阶段只是借 npm 下载二进制，用哪个版本的 node 镜像都行；Alpine 版本要和运行镜像一致（二进制按 musl 和 openssl 版本选）
FROM node:22-alpine3.23 AS schema-engine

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
COPY packages/db/schema-push.mjs ./schema-push.mjs

# ── standalone：整理 Next.js 的 standalone 产物 ──
# 注意：需要先在镜像外执行 pnpm build（BUILD_STANDALONE=true），生成 standalone 输出
FROM alpine:3.23 AS standalone

WORKDIR /app

COPY apps/admin/.next/standalone ./

# sharp（next/image 的图片优化）的预编译包按平台分，每套约 17MB。构建机上 pnpm 会把 glibc 和 musl
# 两套都装进来，在 macOS 上构建还会带上 darwin 的。运行镜像是 Alpine（musl），只留 linuxmusl 那套，
# 再清掉指向已删目录的软链接。
RUN cd node_modules/.pnpm && \
    for dir in @img+sharp-*; do \
      case "$dir" in \
        @img+sharp-linuxmusl-*|@img+sharp-libvips-linuxmusl-*) ;; \
        *) rm -rf "$dir" ;; \
      esac; \
    done && \
    find /app/node_modules -type l -name 'sharp-*' ! -exec test -e {} \; -delete

# ── 运行镜像 ──
# 用 Alpine 自带的 nodejs 包，不用 node 官方镜像：官方镜像里的 node 是 125MB 的静态二进制，还带着
# npm、yarn 和头文件，运行时都用不到。Node 的大版本跟着 Alpine 分支走（3.23 是 Node 24）。
# icu-data-full 不能省：没有它 Intl 只有英文，界面里 toLocaleString("zh-CN") 在服务端会渲染成英文日期。
FROM alpine:3.23 AS runner

LABEL org.opencontainers.image.source="https://github.com/36node/cyclops" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.description="Cyclops 管理后台（带同步数据库 schema 的脚本）"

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
