# ===========================================
# Database Toolkit Dockerfile
# 仅用于执行 prisma migrate deploy（如 CI/K8s Job）
# 基于 packages/prisma-tools 基础镜像，构建需在仓库根目录执行，且已执行过 pnpm install
# ===========================================

FROM harbor.36node.com/36node/prisma-tools:latest AS runner

WORKDIR /app

# 复制 db 包源文件
COPY packages/db/prisma ./prisma
COPY packages/db/prisma.config.ts ./prisma.config.ts
COPY packages/db/package.json ./package.json

EXPOSE 5555

# 默认启动 Prisma Studio（开发者可通过浏览器访问数据库）
CMD ["npx", "prisma", "studio", "--port", "5555", "--browser", "none"]
