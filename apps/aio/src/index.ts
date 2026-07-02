/**
 * cyclops-aio entry point
 *
 * Reads /etc/cyclops/cyclops.yaml, applies CYCLOPS_* env overrides,
 * and writes /etc/cyclops/env for runit services to source.
 */

import { mkdirSync, writeFileSync } from "node:fs";

import { loadConfig } from "./config";
import { configToEnvLines } from "./env";

const ENV_OUTPUT_PATH = "/etc/cyclops/env";

function main(): void {
  console.log("[aio] Loading configuration...");
  const config = loadConfig();

  console.log("[aio] Generating environment file...");
  const lines = configToEnvLines(config);
  const content = lines.join("\n");

  mkdirSync("/etc/cyclops", { recursive: true });
  writeFileSync(ENV_OUTPUT_PATH, content, "utf8");

  console.log(`[aio] Environment written to ${ENV_OUTPUT_PATH}`);
}

main();
