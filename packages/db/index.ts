/**
 * Prisma Database Client
 *
 * 仅供 services/cyclops 等服务使用
 * 前端应用（admin）不应直接导入此模块
 */

import { PrismaClient } from "./generated/client";

const globalForPrisma = global as unknown as { prisma: PrismaClient };

const databaseUrl =
  process.env.DATABASE_URL ||
  "mongodb://localhost:27017/cyclops-local?directConnection=true";

export const db =
  globalForPrisma.prisma ||
  new PrismaClient({
    datasourceUrl: databaseUrl,
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}

export * from "./generated/client";
