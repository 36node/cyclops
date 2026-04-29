# ===========================================
# Database Toolkit Dockerfile
# 提供 prisma db push 和 prisma studio
# ===========================================

FROM node:22-alpine AS runner

WORKDIR /app

# 安装依赖（放在 COPY 前以利用 Docker 层缓存）
RUN npm install prisma@6.19.0 @prisma/client@6.19.0 dotenv tsx --no-save

# 复制 db 包源文件
COPY packages/db/prisma ./prisma
COPY packages/db/prisma.config.ts ./prisma.config.ts
COPY packages/db/package.json ./package.json
COPY packages/db/index.ts ./index.ts

# 生成 Prisma Client
RUN npx prisma generate

EXPOSE 5555

# 默认启动 Prisma Studio（开发者可通过浏览器访问数据库）
CMD ["npx", "prisma", "studio", "--port", "5555", "--browser", "none"]
