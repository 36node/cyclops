#!/usr/bin/env node
// biome-ignore-all lint/suspicious/noMisplacedAssertion: Standalone CI verification script, not a test runner module.
// Isolated databases only: never change the database named by DATABASE_URL.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dbDir = fileURLToPath(new URL("../../packages/db/", import.meta.url));
const require = createRequire(`${dbDir}/package.json`);
const { Client } = require("pg");
const prisma = require.resolve("prisma/build/index.js");
const fromPrisma = createRequire(require.resolve("prisma/package.json"));
const engineDir = path.dirname(
  fromPrisma.resolve("@prisma/engines/package.json")
);
const engine = path.join(
  engineDir,
  readdirSync(engineDir).find((file) => file.startsWith("schema-engine-"))
);
const temp = mkdtempSync(path.join(tmpdir(), "cyclops-migrations-"));
assert.ok(process.env.DATABASE_URL, "DATABASE_URL is required");
const serverUrl = new URL(process.env.DATABASE_URL);
const admin = new Client({ connectionString: serverUrl.toString() });
const databases = [];
const clients = [];

async function database(label) {
  const name = `migration_check_${label}_${process.pid}_${Date.now()}`;
  await admin.query(`CREATE DATABASE "${name}"`);
  databases.push(name);
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  const client = new Client({ connectionString: url.toString() });
  await client.connect();
  clients.push(client);
  return { url: url.toString(), client };
}

function run(db, args, expected = 0) {
  const result = spawnSync(process.execPath, args, {
    cwd: dbDir,
    env: {
      ...process.env,
      DATABASE_URL: db.url,
      PRISMA_SCHEMA_ENGINE_BINARY: engine,
    },
    encoding: "utf8",
  });
  if (result.status !== expected) {
    // Prisma output omits database passwords; additionally redact the full URL.
    console.error(
      `${result.stdout}${result.stderr}`.replaceAll(db.url, "[database]")
    );
  }
  assert.equal(result.status, expected, args.join(" "));
  return `${result.stdout}${result.stderr}`;
}
function deploy(db) {
  run(db, ["migrate-deploy.mjs"]);
}
function diff(db, schema = "prisma/schema.prisma") {
  run(db, [
    prisma,
    "migrate",
    "diff",
    "--from-config-datasource",
    "--to-schema",
    schema,
    "--exit-code",
  ]);
}

await admin.connect();
try {
  const fresh = await database("fresh");
  deploy(fresh);
  diff(fresh);
  run(fresh, [prisma, "migrate", "deploy"]);
  const applied = await fresh.client.query(
    'SELECT migration_name, checksum FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL'
  );
  assert.ok(applied.rows.some((row) => row.migration_name === "0_init"));
  const expectedChecksum = createHash("sha256")
    .update(readFileSync(`${dbDir}/prisma/migrations/0_init/migration.sql`))
    .digest("hex");
  assert.equal(
    applied.rows.find((row) => row.migration_name === "0_init").checksum,
    expectedChecksum
  );
  console.log(
    "Empty database: migrations match schema, repeated deploy succeeds"
  );

  const pushed = await database("push");
  run(pushed, ["schema-push.mjs"]);
  diff(pushed);
  run(pushed, ["schema-push.mjs"]);
  console.log("Explicit db-push: schema matches and repeated push succeeds");

  const legacy = await database("legacy");
  const baseline = readFileSync(
    `${dbDir}/prisma/migrations/0_init/migration.sql`,
    "utf8"
  );
  await legacy.client.query(baseline);
  await legacy.client.query(
    'INSERT INTO "UserToken" (id, username, name, token_hash) VALUES ($1, $2, $3, $4)',
    ["migration-fixture", "admin", "保留数据", "fixture-hash"]
  );
  await legacy.client.query(`
    INSERT INTO "Environment" (id, name, type, updated_at) VALUES ('demo', 'demo', 'helm', now());
    INSERT INTO "ClusterNamespace" (environment_id, name, kind, created_by, accounts)
    VALUES ('demo', 'idle', 'personal', 'alice', '{alice}'),
           ('demo', 'active', 'shared', 'alice', '{alice,bob}');
    INSERT INTO "App" (id, key, name, environment_id, namespace, release, chart_ref, updated_at)
    VALUES ('app_demo79', 'app-demo79', 'shop', 'demo', 'active', 'shop-demo79', 'oci://example.org/chart', now());
    INSERT INTO "NamespaceSecret" (environment_id, namespace, kind, name, updated_at)
    VALUES ('demo', 'active', 'shared', 'KEEP_ME', now());
  `);
  const before = await legacy.client.query('SELECT * FROM "UserToken"');
  diff(legacy, "baseline/schema.prisma");
  // 官方 CLI 拒绝没有迁移历史的非空库；migrate-deploy.mjs 和 0_init 快照一致时自动 baseline
  assert.match(run(legacy, [prisma, "migrate", "deploy"], 1), /P3005/);
  assert.match(run(legacy, ["migrate-deploy.mjs"]), /baseline/);
  assert.match(run(legacy, ["migrate-deploy.mjs"]), /No pending migrations/);
  run(legacy, [prisma, "migrate", "deploy"]);
  const after = await legacy.client.query('SELECT * FROM "UserToken"');
  assert.deepEqual(after.rows, before.rows);
  const namespaces = await legacy.client.query(`
    SELECT name, owner, accounts, registry_version, registry_synced_version, registry_error
    FROM "ClusterNamespace" ORDER BY name
  `);
  assert.deepEqual(namespaces.rows, [
    {
      name: "active",
      owner: "alice",
      accounts: ["alice", "bob"],
      registry_version: 0,
      registry_synced_version: -1,
      registry_error: null,
    },
    {
      name: "idle",
      owner: "alice",
      accounts: ["alice"],
      registry_version: 0,
      registry_synced_version: 0,
      registry_error: null,
    },
  ]);
  const shared = await legacy.client.query(
    'SELECT kind, name FROM "NamespaceSecret"'
  );
  assert.deepEqual(shared.rows, [{ kind: "shared", name: "KEEP_ME" }]);
  const marked = await legacy.client.query(
    'SELECT checksum, applied_steps_count FROM "_prisma_migrations" WHERE migration_name = $1',
    ["0_init"]
  );
  assert.equal(marked.rows[0].checksum, expectedChecksum);
  assert.equal(marked.rows[0].applied_steps_count, 0);
  diff(legacy);
  console.log(
    "Existing database: deploy baselines automatically and preserves fixture fields"
  );

  const overrides = await database("overrides");
  await overrides.client.query(baseline);
  await overrides.client.query(
    `INSERT INTO "TargetConfig" (app_id, environment_id, profile, overrides, updated_at)
     VALUES ('legacy', 'old-cluster', 'prod', '{"replicas":2}', now())`
  );
  assert.match(
    run(overrides, ["migrate-deploy.mjs"], 1),
    /Cannot retire TargetConfig/
  );
  const retained = await overrides.client.query(
    'SELECT overrides FROM "TargetConfig"'
  );
  assert.deepEqual(retained.rows, [{ overrides: { replicas: 2 } }]);
  console.log("Legacy overrides: migration stops without losing data");

  const manual = await database("manual");
  await manual.client.query(baseline);
  run(manual, ["baseline.mjs"]);
  deploy(manual);
  diff(manual);
  console.log("Existing database: explicit baseline tool still works");

  const inventory = await database("registry_inventory");
  await inventory.client.query(baseline);
  await inventory.client.query(`
    INSERT INTO "Environment" (id, name, type, updated_at) VALUES ('demo', 'demo', 'helm', now());
    INSERT INTO "NamespaceSecret" (environment_id, namespace, kind, name, username, updated_at)
    VALUES ('demo', 'active', 'registry', 'example.org', 'robot', now());
  `);
  assert.match(
    run(inventory, ["migrate-deploy.mjs"], 1),
    /Legacy namespace registry metadata/
  );
  const retainedRegistry = await inventory.client.query(
    'SELECT name, username FROM "NamespaceSecret"'
  );
  assert.deepEqual(retainedRegistry.rows, [
    { name: "example.org", username: "robot" },
  ]);
  console.log(
    "Legacy registry inventory: upgrade stops before dropping metadata"
  );

  const drift = await database("drift");
  await drift.client.query(baseline);
  await drift.client.query(
    'ALTER TABLE "UserToken" DROP COLUMN last_used_from'
  );
  assert.match(run(drift, ["migrate-deploy.mjs"], 1), /last_used_from/);
  run(drift, ["baseline.mjs"], 2);
  const history = await drift.client.query(
    "SELECT to_regclass('public._prisma_migrations') AS history"
  );
  assert.equal(history.rows[0].history, null);
  console.log(
    "Drifted database: deploy and baseline refuse without creating migration history"
  );

  // Keep additional test migrations outside the repository.
  cpSync(`${dbDir}/prisma`, `${temp}/prisma`, { recursive: true });
  cpSync(`${dbDir}/baseline`, `${temp}/baseline`, { recursive: true });
  cpSync(`${dbDir}/migrate-deploy.mjs`, `${temp}/migrate-deploy.mjs`);

  // push 出来的旧库升级到带后续 migration 的版本：只记 0_init，后面的照常执行
  mkdirSync(`${temp}/prisma/migrations/1_later`);
  writeFileSync(
    `${temp}/prisma/migrations/1_later/migration.sql`,
    'CREATE TABLE "LaterFixture" (id INTEGER PRIMARY KEY);\n'
  );
  // 仓库里 0_init 之后已有的 migration 也要照常执行（各占一步），按目录名排序
  const later = readdirSync(`${temp}/prisma/migrations`, {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory() && entry.name !== "0_init")
    .map((entry) => entry.name)
    .sort();
  const upgraded = await database("upgraded");
  await upgraded.client.query(baseline);
  assert.match(
    run(upgraded, [`${temp}/migrate-deploy.mjs`]),
    new RegExp(`Applied migrations: ${later.join(", ")}`)
  );
  const steps = await upgraded.client.query(
    'SELECT migration_name, applied_steps_count FROM "_prisma_migrations" ORDER BY migration_name'
  );
  assert.deepEqual(
    steps.rows.map((row) => [row.migration_name, row.applied_steps_count]),
    [["0_init", 0], ...later.map((name) => [name, 1])]
  );
  rmSync(`${temp}/prisma/migrations/1_later`, { recursive: true });
  console.log(
    "Existing database with later migrations: baseline 0_init, apply the rest"
  );

  mkdirSync(`${temp}/prisma/migrations/1_failure`);
  writeFileSync(
    `${temp}/prisma/migrations/1_failure/migration.sql`,
    "SELECT 1 / 0;\n"
  );
  const failed = await database("failed");
  assert.match(run(failed, [`${temp}/migrate-deploy.mjs`], 1), /P3018/);
  assert.match(run(failed, [`${temp}/migrate-deploy.mjs`], 1), /P3009/);
  writeFileSync(
    `${temp}/prisma.config.mjs`,
    `export default { schema: ${JSON.stringify(`${temp}/prisma/schema.prisma`)}, migrations: { path: ${JSON.stringify(`${temp}/prisma/migrations`)} }, datasource: { url: process.env.DATABASE_URL } };`
  );
  assert.match(
    run(
      failed,
      [prisma, "migrate", "deploy", "--config", `${temp}/prisma.config.mjs`],
      1
    ),
    /P3009/
  );
  console.log("Failed migration: engine and CLI both block subsequent deploy");

  rmSync(`${temp}/prisma/migrations/1_failure`, { recursive: true });
  mkdirSync(`${temp}/prisma/migrations/1_lock`);
  writeFileSync(
    `${temp}/prisma/migrations/1_lock/migration.sql`,
    "SELECT pg_sleep(1);\n"
  );
  const concurrent = await database("concurrent");
  function worker() {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [`${temp}/migrate-deploy.mjs`], {
        env: {
          ...process.env,
          DATABASE_URL: concurrent.url,
          PRISMA_SCHEMA_ENGINE_BINARY: engine,
        },
        stdio: "ignore",
      });
      child.on("error", reject);
      child.on("close", (code) =>
        code === 0
          ? resolve()
          : reject(new Error(`Concurrent migration exited ${code}`))
      );
    });
  }
  await Promise.all([worker(), worker()]);
  const locks = await concurrent.client.query(
    'SELECT migration_name, count(*)::int AS count FROM "_prisma_migrations" GROUP BY migration_name'
  );
  assert.ok(locks.rows.every((row) => row.count === 1));
  assert.ok(locks.rows.some((row) => row.migration_name === "1_lock"));
  console.log(
    "Concurrent deploy: advisory locking applies each migration only once"
  );
} finally {
  await Promise.all(clients.map((client) => client.end()));
  for (const name of databases) {
    await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
  }
  await admin.end();
  rmSync(temp, { recursive: true, force: true });
}
