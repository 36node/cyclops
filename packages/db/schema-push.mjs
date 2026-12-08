#!/usr/bin/env node

/**
 * 把 prisma/ 下的 schema 同步到数据库，行为对齐 `prisma db push`，但不需要 Prisma CLI。
 *
 * admin 镜像用它同步 schema（chart 的 initContainer、docker compose 的 db-push）。完整的 Prisma CLI
 * 装下来约 250MB，真正干活的只有 20MB 出头的 schema engine，所以镜像里只带这个二进制，由本脚本
 * 直接调用（[ADR-0007](../../docs/adr/0007-release-artifacts.md)）。本地开发和 CI 仍然用 `prisma db push`。
 *
 * 用的是 schema engine 的内部接口（和 CLI 的调用方式一致，没有公开文档），所以：
 * - 二进制的版本必须和 packages/db/package.json 里的 prisma 一致（Dockerfile 按这个版本取）；
 * - 仅用于 chart 显式选择 web.migration.mode=db-push；默认部署走 migrate-deploy.mjs。
 *
 * 和 `prisma db push` 一样：
 * - 数据库不存在时先建库；
 * - 变更会丢数据（删表、删列、加唯一约束等）时不执行、以非零状态退出，
 *   确认可以丢弃后加 --accept-data-loss 重跑；
 * - 变更无法执行（比如给有数据的表加没有默认值的必填列）时以非零状态退出。
 *
 * 用法：DATABASE_URL=postgresql://... node schema-push.mjs [--accept-data-loss]
 * 环境变量：
 *   DATABASE_URL                 必填
 *   PRISMA_SCHEMA_ENGINE_BINARY  schema engine 的路径，默认是本文件旁边的 schema-engine
 */

import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const ACCEPT_DATA_LOSS = "--accept-data-loss";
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

function parseArgs(argv) {
  const unknown = argv.filter((arg) => arg !== ACCEPT_DATA_LOSS);
  if (unknown.length > 0) {
    fail(
      `不认识的参数：${unknown.join(" ")}\n用法：node schema-push.mjs [${ACCEPT_DATA_LOSS}]`
    );
  }
  return { force: argv.includes(ACCEPT_DATA_LOSS) };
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

/** 以 JSON-RPC（stdio）调用 schema engine 的 schemaPush，即 `prisma db push` 背后的方法 */
function schemaPush(datasource, schemaFiles, force) {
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
      // engine 反过来发给调用方的请求（schemaPush 用不到），回一个空结果，免得它一直等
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
        method: "schemaPush",
        params: {
          force,
          schema: { files: schemaFiles },
          // prisma.config.ts 里没有声明外部表和外部枚举
          filters: { externalTables: [], externalEnums: [] },
        },
      })}\n`
    );
  });
}

function printList(title, items) {
  console.error(title);
  for (const item of items) {
    console.error(`  • ${item}`);
  }
}

async function main() {
  const { force } = parseArgs(process.argv.slice(2));

  const url = process.env.DATABASE_URL;
  if (!url) {
    fail("没有设置 DATABASE_URL");
  }
  if (!existsSync(enginePath)) {
    fail(
      `找不到 schema engine：${enginePath}（可以用 PRISMA_SCHEMA_ENGINE_BINARY 指定）`
    );
  }
  const schemaFiles = loadSchemaFiles();
  const datasource = JSON.stringify({ url });

  await ensureDatabaseExists(datasource);

  let result;
  try {
    result = await schemaPush(datasource, schemaFiles, force);
  } catch (error) {
    fail(`同步 schema 失败。${error.message}`);
  }
  const { executedSteps, warnings = [], unexecutable = [] } = result;

  if (unexecutable.length > 0) {
    printList("有无法执行的变更，数据库没有改动：", unexecutable);
    process.exit(1);
  }
  if (warnings.length > 0 && !force) {
    printList("这些变更会丢数据，数据库没有改动：", warnings);
    console.error(
      `先备份并确认可以丢弃，再加 ${ACCEPT_DATA_LOSS} 重跑；或者先手工处理好数据。`
    );
    process.exit(1);
  }
  if (warnings.length > 0) {
    printList(`已按 ${ACCEPT_DATA_LOSS} 执行这些会丢数据的变更：`, warnings);
  }
  console.log(
    executedSteps === 0
      ? "数据库已经和 schema 一致。"
      : `数据库已和 schema 同步，执行了 ${executedSteps} 步变更。`
  );
}

await main();
