#!/usr/bin/env node
/**
 * 精简镜像的 migrate deploy 入口；使用 Prisma 7.9.1 CLI 相同的 applyMigrations RPC。
 * 引擎负责 SQL 执行、迁移历史/checksum、advisory lock 和失败迁移阻断。
 * 不调用 schemaPush，不 reset，也不需要 shadow database。
 *
 * 唯一多做的一步是 push 时代的库（ADR-0010）：库里没有 _prisma_migrations、不是空库，
 * 而且和 baseline/schema.prisma（0_init 的状态）完全一致时，先把 0_init 记成已应用，
 * 再照常 deploy。不一致就报出差异并退出，不做任何改动。
 *
 * 内部 RPC 必须与 package.json 的精确 Prisma 版本一起升级，并通过 CLI 对照测试
 * （tools/ci/check-migrations.mjs）。
 */
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

// 数据库不存在
const DATABASE_NOT_FOUND = "P1003";
// markMigrationApplied：已经记成应用过了（多个副本同时 baseline 时会遇到）
const ALREADY_APPLIED = "P3008";
// push 时代结束时的 schema 就是 0_init；baseline/schema.prisma 是它的快照
const BASELINE_MIGRATION = "0_init";
// prisma.config.ts 里没有声明外部表和外部枚举
const FILTERS = { externalTables: [], externalEnums: [] };

const here = path.dirname(fileURLToPath(import.meta.url));
const schemaDir = path.join(here, "prisma");
const baselineDir = path.join(here, "baseline");

function fail(message) {
  console.error(message);
  process.exit(1);
}

/** 镜像里 schema engine 在本文件旁边；本地开发时从 node_modules 里的 @prisma/engines 找 */
function findEngine() {
  if (process.env.PRISMA_SCHEMA_ENGINE_BINARY) {
    return process.env.PRISMA_SCHEMA_ENGINE_BINARY;
  }
  const bundled = path.join(here, "schema-engine");
  if (existsSync(bundled)) {
    return bundled;
  }
  try {
    const require = createRequire(import.meta.url);
    const fromPrisma = createRequire(require.resolve("prisma/package.json"));
    const dir = path.dirname(
      fromPrisma.resolve("@prisma/engines/package.json")
    );
    const binary = readdirSync(dir).find((file) =>
      file.startsWith("schema-engine-")
    );
    return binary ? path.join(dir, binary) : null;
  } catch {
    return null;
  }
}

function loadSchemaFiles(dir) {
  const files = readdirSync(dir, { recursive: true })
    .filter((name) => name.endsWith(".prisma"))
    .sort()
    .map((name) => path.join(dir, name));
  if (files.length === 0) {
    fail(`${dir} 下没有 .prisma 文件`);
  }
  return files.map((file) => ({
    path: file,
    content: readFileSync(file, "utf8"),
  }));
}

/** schema engine 把日志按行写成 JSON；取出其中带错误码的那条 */
function engineErrorFromLogs(stderr) {
  for (const line of stderr.split("\n")) {
    try {
      const log = JSON.parse(line);
      if (log.level === "ERROR" && log.fields?.message) {
        return { code: log.fields.error_code, message: log.fields.message };
      }
    } catch {
      // 不是 JSON 的行忽略
    }
  }
  return null;
}

function describe(error) {
  return error.code ? `${error.code}: ${error.message}` : error.message;
}

/** 执行 `schema-engine cli <command>`，成功返回 null，失败返回 { code, message } */
function engineCli(engine, datasource, command) {
  return new Promise((resolve, reject) => {
    const child = spawn(engine, ["--datasource", datasource, "cli", command], {
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve(null);
        return;
      }
      resolve(
        engineErrorFromLogs(stderr) ?? {
          message: stderr.trim() || `schema engine 以状态 ${code} 退出`,
        }
      );
    });
  });
}

async function ensureDatabaseExists(engine, datasource) {
  const error = await engineCli(engine, datasource, "can-connect-to-database");
  if (!error) {
    return;
  }
  if (error.code !== DATABASE_NOT_FOUND) {
    fail(`连不上数据库。${describe(error)}`);
  }
  const createError = await engineCli(engine, datasource, "create-database");
  if (createError) {
    fail(`建库失败。${describe(createError)}`);
  }
  console.log("数据库不存在，已创建。");
}

function parseJsonLine(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

class EngineError extends Error {
  constructor({ code, message }) {
    super(describe({ code, message }));
    this.code = code;
  }
}

/** JSON-RPC 的 error：错误码和说明在 data 里 */
function rpcError(error) {
  const data = error.data ?? {};
  return new EngineError({
    code: data.error_code,
    message: data.message ?? error.message,
  });
}

/** engine 反过来发的 print 等请求要求响应，否则会一直等；print 的内容记下来 */
function answerEngine(child, message, printed) {
  if (message.method === undefined || message.id === undefined) {
    return;
  }
  if (message.method === "print" && message.params?.content) {
    printed.push(message.params.content);
  }
  child.stdin.write(
    `${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: {} })}\n`
  );
}

/**
 * 以 JSON-RPC（stdio）调用 schema engine 的一个方法，返回 { result, printed }。
 * printed 是 engine 反过来发的 print 请求的内容（比如 diff 的摘要）。
 */
function rpc(ctx, method, params) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      ctx.engine,
      [
        "--datasource",
        ctx.datasource,
        ...ctx.schemaFiles.flatMap((file) => ["--datamodels", file.path]),
      ],
      { stdio: ["pipe", "pipe", "pipe"] }
    );
    const requestId = 1;
    const printed = [];
    let stderr = "";
    let settled = false;
    const settle = (action, value) => {
      if (settled) {
        return;
      }
      settled = true;
      child.kill();
      action(value);
    };

    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (error) => settle(reject, error));
    child.on("close", (code) => {
      const error = engineErrorFromLogs(stderr);
      settle(
        reject,
        error
          ? new EngineError(error)
          : new Error(
              stderr.trim() ||
                `schema engine 没有返回结果就退出了（状态 ${code}）`
            )
      );
    });

    createInterface({
      input: child.stdout,
      crlfDelay: Number.POSITIVE_INFINITY,
    }).on("line", (line) => {
      const message = parseJsonLine(line);
      if (!message) {
        return;
      }
      if (message.id === requestId && message.method === undefined) {
        if (message.error) {
          settle(reject, rpcError(message.error));
        } else {
          settle(resolve, { result: message.result, printed });
        }
        return;
      }
      answerEngine(child, message, printed);
    });

    child.stdin.write(
      `${JSON.stringify({ jsonrpc: "2.0", id: requestId, method, params })}\n`
    );
  });
}

function loadMigrations() {
  const baseDir = path.join(schemaDir, "migrations");
  // 缺文件必须失败，不能把打包错误当作没有待执行迁移。
  const lockfile = {
    path: "migration_lock.toml",
    content: readFileSync(path.join(baseDir, "migration_lock.toml"), "utf8"),
  };
  const migrationDirectories = readdirSync(baseDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => ({
      path: entry.name,
      migrationFile: {
        path: "migration.sql",
        content: {
          tag: "ok",
          value: readFileSync(
            path.join(baseDir, entry.name, "migration.sql"),
            "utf8"
          ),
        },
      },
    }));
  if (migrationDirectories.length === 0) {
    fail("镜像没有包含 SQL migrations，停止部署");
  }
  return { baseDir, lockfile, migrationDirectories, shadowDbInitScript: "" };
}

/** 比较两边的 schema，返回 { same, summary } */
async function diff(ctx, from, to) {
  const { result, printed } = await rpc(ctx, "diff", {
    from,
    to,
    script: false,
    exitCode: true,
    filters: FILTERS,
  });
  return { same: result.exitCode === 0, summary: printed.join("\n").trim() };
}

/**
 * 库里没有 migration 记录时：空库直接返回，交给 applyMigrations 从头建；
 * 和 0_init 的快照一致就只把 0_init 记成已应用（不执行它的 SQL）；否则不改动并退出。
 */
async function baselinePushedDatabase(ctx) {
  const database = {
    tag: "schemaDatasource",
    files: ctx.schemaFiles,
    configDir: here,
  };
  const empty = await diff(ctx, { tag: "empty" }, database);
  if (empty.same) {
    return;
  }
  const snapshot = {
    tag: "schemaDatamodel",
    files: loadSchemaFiles(baselineDir),
  };
  const current = await diff(ctx, database, snapshot);
  if (!current.same) {
    console.error(
      `库里有表但没有 migration 记录，而且和 ${BASELINE_MIGRATION} 的 schema 不一致，没有做任何改动。`
    );
    console.error(`从库到 ${BASELINE_MIGRATION} 的差异：\n${current.summary}`);
    fail(
      "按 docs/runbooks/database-migrations.md 的「从 db push 管理的现有库升级」处理。"
    );
  }
  try {
    await rpc(ctx, "markMigrationApplied", {
      migrationsList: ctx.migrationsList,
      migrationName: BASELINE_MIGRATION,
    });
  } catch (error) {
    if (error.code !== ALREADY_APPLIED) {
      throw error;
    }
  }
  console.log(
    `库和 ${BASELINE_MIGRATION} 的 schema 一致但没有 migration 记录（以前用 db push 同步），已把 ${BASELINE_MIGRATION} 记成已应用（baseline）。`
  );
}

async function main() {
  if (process.argv.length > 2) {
    fail("migrate-deploy.mjs 不接受参数（不支持 reset 或 force）");
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    fail("没有设置 DATABASE_URL");
  }
  const engine = findEngine();
  if (!(engine && existsSync(engine))) {
    fail("找不到 schema engine");
  }
  const ctx = {
    engine,
    datasource: JSON.stringify({ url }),
    schemaFiles: loadSchemaFiles(schemaDir),
    migrationsList: loadMigrations(),
  };
  await ensureDatabaseExists(engine, ctx.datasource);
  try {
    const { result: history } = await rpc(ctx, "diagnoseMigrationHistory", {
      migrationsList: ctx.migrationsList,
      optInToShadowDatabase: false,
      filters: FILTERS,
    });
    if (!history.hasMigrationsTable) {
      await baselinePushedDatabase(ctx);
    }
    const { result } = await rpc(ctx, "applyMigrations", {
      migrationsList: ctx.migrationsList,
      filters: FILTERS,
    });
    const applied = result.appliedMigrationNames;
    console.log(
      applied.length === 0
        ? "No pending migrations to apply."
        : `Applied migrations: ${applied.join(", ")}`
    );
  } catch (error) {
    fail(`Migration deploy failed: ${error.message}`);
  }
}

await main();
