import "server-only";

import { readFileSync, statSync } from "node:fs";

import { createEnv } from "@t3-oss/env-nextjs";
import z from "zod";

import {
  DEV_PASSWORD_RSA_PRIVATE_KEY,
  DEV_PASSWORD_RSA_PUBLIC_KEY,
} from "./lib/password-transport-dev-pem.server";

function normalizeSecret(value: string | undefined) {
  return value?.replace(/\\n/g, "\n").trim();
}

function readSecretFile(path: string | undefined, name: string) {
  if (!path) {
    return;
  }

  try {
    if (!statSync(path).isFile()) {
      throw new Error(`Path is not a file: ${path}`);
    }
    return normalizeSecret(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`Failed to read ${name} from ${path}`, {
      cause: error,
    });
  }
}

export const env = createEnv({
  server: {
    APPLICATION_REFRESH_MS: z.coerce.number().int().positive().default(30_000),
    GLANCE_REFRESH_MS: z.coerce.number().int().positive().default(30_000),
    NODE_MONITORING_REFRESH_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(30_000),
    PASSWORD_RSA_PRIVATE_KEY_PATH: z.string().optional(),
    PASSWORD_RSA_PUBLIC_KEY_PATH: z.string().optional(),
    PASSWORD_RSA_PRIVATE_KEY: z.string().default(DEV_PASSWORD_RSA_PRIVATE_KEY),
    PASSWORD_RSA_PUBLIC_KEY: z.string().default(DEV_PASSWORD_RSA_PUBLIC_KEY),
    PROMETHEUS_ENDPOINT: z
      .url()
      .default("http://prometheus-kube-prometheus-prometheus.monitoring:9090"),
    PROMETHEUS_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
    CI_RUNNER_API_TOKEN: z.string().min(20).optional(),
    STORAGE_MONITORING_REFRESH_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(30_000),
    TEST_HARNESS_ENABLED: z.coerce.boolean().default(false),
    SHARE_PATH: z.string().default("/var/lib/cyclops/shared"),
    UPLOAD_SIZE_LIMIT: z.string().default("100mb"),
    WEBHOOK_PUBLIC_BASE_URL: z.url().optional(),
    /**
     * 是否启用应用部署（ADR-0002）：导航里的「部署」和启动时对 agent 的监听。
     * 这是唯一的部署方式，默认开启；没有 MQTT broker 的安装设为 false。
     */
    CYCLOPS_DEPLOY_ENABLED: z.enum(["true", "false"]).default("true"),
    NAMESPACE: z.string().default("cyclops"),
  },
  client: {},
  runtimeEnv: {
    APPLICATION_REFRESH_MS: process.env.APPLICATION_REFRESH_MS,
    GLANCE_REFRESH_MS: process.env.GLANCE_REFRESH_MS,
    NODE_MONITORING_REFRESH_MS: process.env.NODE_MONITORING_REFRESH_MS,
    PASSWORD_RSA_PRIVATE_KEY_PATH: process.env.PASSWORD_RSA_PRIVATE_KEY_PATH,
    PASSWORD_RSA_PUBLIC_KEY_PATH: process.env.PASSWORD_RSA_PUBLIC_KEY_PATH,
    PASSWORD_RSA_PRIVATE_KEY:
      readSecretFile(
        process.env.PASSWORD_RSA_PRIVATE_KEY_PATH,
        "PASSWORD_RSA_PRIVATE_KEY"
      ) ?? normalizeSecret(process.env.PASSWORD_RSA_PRIVATE_KEY),
    PASSWORD_RSA_PUBLIC_KEY:
      readSecretFile(
        process.env.PASSWORD_RSA_PUBLIC_KEY_PATH,
        "PASSWORD_RSA_PUBLIC_KEY"
      ) ?? normalizeSecret(process.env.PASSWORD_RSA_PUBLIC_KEY),
    PROMETHEUS_ENDPOINT: process.env.PROMETHEUS_ENDPOINT,
    PROMETHEUS_TIMEOUT_MS: process.env.PROMETHEUS_TIMEOUT_MS,
    CI_RUNNER_API_TOKEN: process.env.CI_RUNNER_API_TOKEN,
    STORAGE_MONITORING_REFRESH_MS: process.env.STORAGE_MONITORING_REFRESH_MS,
    TEST_HARNESS_ENABLED: process.env.TEST_HARNESS_ENABLED,
    SHARE_PATH: process.env.SHARE_PATH,
    UPLOAD_SIZE_LIMIT: process.env.UPLOAD_SIZE_LIMIT,
    WEBHOOK_PUBLIC_BASE_URL: process.env.WEBHOOK_PUBLIC_BASE_URL,
    CYCLOPS_DEPLOY_ENABLED: process.env.CYCLOPS_DEPLOY_ENABLED,
    NAMESPACE: process.env.KUBE_NAMESPACE,
  },
});
