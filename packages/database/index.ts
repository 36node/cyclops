import "server-only";

import { neonConfig } from "@neondatabase/serverless";
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import ws from "ws";

import { env } from "./env";
import { PrismaClient } from "./generated/client";

const globalForPrisma = global as unknown as { prisma: PrismaClient };

const databaseUrl = env().DATABASE_URL;
const databaseHost = (() => {
  try {
    return new URL(databaseUrl).hostname;
  } catch {
    return null;
  }
})();

// This Prisma Client is generated in "driver adapter" mode, so we must always provide an adapter.
// - Neon: use the Neon WebSocket driver via `@prisma/adapter-neon`
// - Local/docker/other Postgres: use TCP via `@prisma/adapter-pg`
const useNeonAdapter = databaseHost?.endsWith("neon.tech") ?? false;

if (useNeonAdapter) {
  neonConfig.webSocketConstructor = ws;
}

const createClient = () => {
  if (useNeonAdapter) {
    const adapter = new PrismaNeon({ connectionString: databaseUrl });
    return new PrismaClient({ adapter });
  }

  const pool = new Pool({ connectionString: databaseUrl });
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
};

export const database = globalForPrisma.prisma || createClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = database;
}

export * from "./generated/client";
