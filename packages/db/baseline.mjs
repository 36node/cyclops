#!/usr/bin/env node
// Only an explicit operator command may baseline an existing database.
// The snapshot and 0_init migration are immutable after the first baseline.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required; no implicit database is allowed");
}
const require = createRequire(import.meta.url);
const prisma = require.resolve("prisma/build/index.js");
const cwd = fileURLToPath(new URL(".", import.meta.url));

function run(args) {
  const result = spawnSync(process.execPath, [prisma, ...args], {
    cwd,
    env: process.env,
    stdio: "inherit",
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

// Refuse to mark missing/different schema as applied. Never apply 0_init SQL here.
run([
  "migrate",
  "diff",
  "--from-config-datasource",
  "--to-schema",
  "baseline/schema.prisma",
  "--exit-code",
]);
run(["migrate", "resolve", "--applied", "0_init"]);
