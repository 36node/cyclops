# ===========================================
# Playground Application Dockerfile
# 用于 Next.js standalone 模式的生产镜像
# ===========================================

FROM harbor-sh.haivivi.cn/common/node:22-alpine3.23 AS runner

WORKDIR /app

# 设置生产环境变量
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3001
ENV HOSTNAME="0.0.0.0"

# 创建非 root 用户
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# 复制 standalone 构建产物
# 注意：需要在 CI 中先执行 pnpm build，生成 standalone 输出
COPY apps/playground/.next/standalone ./
COPY apps/playground/.next/static ./apps/playground/.next/static

# 设置正确的权限
RUN chown -R nextjs:nodejs /app

USER nextjs

EXPOSE 3001

HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)).then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

CMD ["node", "apps/playground/server.js"]
