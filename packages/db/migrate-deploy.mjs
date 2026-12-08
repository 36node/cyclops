#!/usr/bin/env node
/**
 * 精简镜像的 migrate deploy 入口；使用 Prisma 7.9.1 CLI 相同的 applyMigrations RPC。
 * 引擎负责 SQL 执行、迁移历史/checksum、advisory lock 和失败迁移阻断。
 * 不调用 schemaPush，不自动 baseline，不 reset，也不需要 shadow database。
 * 内部 RPC 必须与 package.json 的精确 Prisma 版本一起升级，并通过 CLI 对照测试。
 */
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

// 数据库不存在
const DATABASE_NOT_FOUND = "P1003";

const here = path.dirname(fileURLToPath(import.meta.url));
const schemaDir = path.join(here, "prisma");
const enginePath =
  process.env.PRISMA_SCHEMA_ENGINE_BINARY || path.join(here, "schema-engine");

function fail(message) {
  console.error(message);
  process.exit(1);
}

function loadSchemaFiles() {
  const files = readdirSync(schemaDir, { recursive: true })
    .filter((name) => name.endsWith(".prisma"))
    .sort()
    .map((name) => path.join(schemaDir, name));
  if (files.length === 0) {
    fail(`${schemaDir} 下没有 .prisma 文件`);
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
function engineCli(datasource, command) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      enginePath,
      ["--datasource", datasource, "cli", command],
      {
        stdio: ["ignore", "ignore", "pipe"],
      }
    );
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

async function ensureDatabaseExists(datasource) {
  const error = await engineCli(datasource, "can-connect-to-database");
  if (!error) {
    return;
  }
  if (error.code !== DATABASE_NOT_FOUND) {
    fail(`连不上数据库。${describe(error)}`);
  }
  const createError = await engineCli(datasource, "create-database");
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

/** JSON-RPC 的 error：错误码和说明在 data 里 */
function rpcError(error) {
  const data = error.data ?? {};
  return new Error(
    describe({ code: data.error_code, message: data.message ?? error.message })
  );
}

/** Prisma 7.9.1 migrate deploy 使用的同一个 applyMigrations RPC。 */
function applyMigrations(datasource, schemaFiles, migrationsList) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      enginePath,
      [
        "--datasource",
        datasource,
        ...schemaFiles.flatMap((file) => ["--datamodels", file.path]),
      ],
      { stdio: ["pipe", "pipe", "pipe"] }
    );
    const requestId = 1;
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
        new Error(
          error
            ? describe(error)
            : stderr.trim() ||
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
          settle(resolve, message.result);
        }
        return;
      }
      // engine 的 print 等通知要求响应；最终输出只记录迁移名称。
      if (message.method !== undefined && message.id !== undefined) {
        child.stdin.write(
          `${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: {} })}\n`
        );
      }
    });

    child.stdin.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: requestId,
        method: "applyMigrations",
        params: {
          migrationsList,
          // prisma.config.ts 里没有声明外部表和外部枚举
          filters: { externalTables: [], externalEnums: [] },
        },
      })}\n`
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

async function main() {
  if (process.argv.length > 2) {
    fail(
      "migrate-deploy.mjs 不接受参数（不支持 reset、force 或自动 baseline）"
    );
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    fail("没有设置 DATABASE_URL");
  }
  if (!existsSync(enginePath)) {
    fail("找不到 schema engine");
  }
  const schemaFiles = loadSchemaFiles();
  const migrationsList = loadMigrations();
  const datasource = JSON.stringify({ url });
  await ensureDatabaseExists(datasource);
  try {
    const { appliedMigrationNames } = await applyMigrations(
      datasource,
      schemaFiles,
      migrationsList
    );
    console.log(
      appliedMigrationNames.length === 0
        ? "No pending migrations to apply."
        : `Applied migrations: ${appliedMigrationNames.join(", ")}`
    );
  } catch (error) {
    fail(`Migration deploy failed: ${error.message}`);
  }
}

await main();
