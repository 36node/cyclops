import "dotenv/config";

import { defineConfig } from "prisma/config";

process.env.DATABASE_URL ??=
  "mongodb://localhost:27017/cyclops-local?directConnection=true";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env.DATABASE_URL,
  },
});
