# ===========================================
# Bull Board Dockerfile
# Provides a standalone Bull Board UI for MQ queues.
# ===========================================

FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=5566

COPY packages/mq/package.json ./package.json

RUN npm install --omit=dev && npm install tsx --no-save

COPY packages/mq/index.ts ./index.ts
COPY packages/mq/board.ts ./board.ts

EXPOSE 5566

CMD ["npx", "tsx", "board.ts"]
