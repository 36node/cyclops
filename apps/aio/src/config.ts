import { existsSync, readFileSync } from "node:fs";

import yaml from "js-yaml";

import { type CyclopsConfig, cyclopsConfigSchema } from "./config-schema.js";

const CONFIG_PATH = "/etc/cyclops/cyclops.yaml";

function loadYamlConfig(): Record<string, unknown> {
  if (!existsSync(CONFIG_PATH)) {
    console.warn(
      `[aio] Config file not found at ${CONFIG_PATH}, using defaults`
    );
    return {};
  }

  const raw = readFileSync(CONFIG_PATH, "utf8");
  const parsed = yaml.load(raw);

  if (typeof parsed !== "object" || parsed === null) {
    throw new Error(
      `Invalid YAML config at ${CONFIG_PATH}: expected an object`
    );
  }

  return parsed as Record<string, unknown>;
}

/**
 * Apply environment variable overrides to a nested config object.
 *
 * Env vars use double-underscore as path separator and uppercase names.
 * Example: `CYCLOPS_AUTH_MODE=stargate` → sets `auth.mode`.
 * Example: `CYCLOPS_DATABASE_URL=postgresql://...` → sets `database.url`.
 */
function applyEnvOverrides(
  config: Record<string, unknown>
): Record<string, unknown> {
  const prefix = "CYCLOPS_";

  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith(prefix) || value === undefined) {
      continue;
    }

    // CYCLOPS_AUTH_MODE → ["auth", "mode"]
    const path = key.slice(prefix.length).toLowerCase().split("__");

    if (path.length < 2) {
      continue;
    }

    setNested(config, path, value);
  }

  return config;
}

function setNested(
  obj: Record<string, unknown>,
  path: string[],
  value: string
): void {
  let current: Record<string, unknown> = obj;

  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i];
    if (key === undefined) {
      continue;
    }

    if (
      !(key in current) ||
      typeof current[key] !== "object" ||
      current[key] === null
    ) {
      current[key] = {};
    }
    current = current[key] as Record<string, unknown>;
  }

  const lastKey = path.at(-1);
  if (lastKey !== undefined) {
    current[lastKey] = value;
  }
}

/**
 * Load and validate the Cyclops AIO configuration.
 *
 * 1. Read `/etc/cyclops/cyclops.yaml`
 * 2. Merge with defaults (fill missing sections)
 * 3. Apply `CYCLOPS_*` environment variable overrides (env wins)
 * 4. Validate with Zod schema, filling in field-level defaults
 */

// Full defaults for all sections so Zod field-level defaults can apply.
// Nested objects need their own {} placeholders too.
const DEFAULTS: Record<string, unknown> = {
  server: {},
  auth: { local: {} },
  database: {},
  redis: {},
  queue: {},
  harbor: {},
  kubernetes: {},
  seed: { applications: {} },
  runner: { ansible: {} },
  admin: {},
  observability: { prometheus: {}, loki: {} },
  security: { passwordRsa: {} },
};

export function loadConfig(): CyclopsConfig {
  const config = loadYamlConfig();

  // Merge defaults under user-provided values so missing sections
  // still get field-level defaults from the Zod schema.
  const merged = applyEnvOverrides({ ...DEFAULTS, ...config });

  const result = cyclopsConfigSchema.safeParse(merged);

  if (!result.success) {
    console.error("[aio] Config validation failed:");
    for (const issue of result.error.issues) {
      console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
    }
    throw new Error("Invalid Cyclops AIO configuration");
  }

  return result.data;
}
