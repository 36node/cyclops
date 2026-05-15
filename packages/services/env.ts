import { createEnv } from "@t3-oss/env-nextjs";
import z from "zod";

export const env = createEnv({
  server: {
    PROMETHEUS_ENDPOINT: z.url().default("http://192.168.198.111:9090"),
    PROMETHEUS_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
    REDIS_URL: z.url().default("redis://localhost:6379"),
    STARGATE_ENDPOINT: z.url().default("https://auth.cyclops-uat.36node.com"),
    STARGATE_API_KEY: z.string().default("abcdefg"),
    STARGATE_JWT_PUBLIC_KEY: z.string().optional(),
    STARGATE_JWT_SECRET: z.string().default("abcdefg"),
    HARBOR_BASE_URL: z.url().default("https://harbor.36node.com/api/v2.0"),
    HARBOR_USERNAME: z.string().default("robot$cyclops-test-deployer"),
    HARBOR_PASSWORD: z.string().optional(),
    KUBERNETES_CONTEXT: z.string().optional(),
    KUBERNETES_KUBECONFIG_PATH: z.string().optional(),
    CYCLOPS_CONFIG_PATH: z.string().default("data/config.json"),
    TEST_HARNESS_ENABLED: z.coerce.boolean().default(false),
  },
  runtimeEnv: {
    PROMETHEUS_ENDPOINT: process.env.PROMETHEUS_ENDPOINT,
    PROMETHEUS_TIMEOUT_MS: process.env.PROMETHEUS_TIMEOUT_MS,
    REDIS_URL: process.env.REDIS_URL,
    STARGATE_ENDPOINT: process.env.STARGATE_ENDPOINT,
    STARGATE_API_KEY: process.env.STARGATE_API_KEY,
    STARGATE_JWT_PUBLIC_KEY: process.env.STARGATE_JWT_PUBLIC_KEY,
    STARGATE_JWT_SECRET: process.env.STARGATE_JWT_SECRET,
    HARBOR_BASE_URL: process.env.HARBOR_BASE_URL,
    HARBOR_USERNAME: process.env.HARBOR_USERNAME,
    HARBOR_PASSWORD: process.env.HARBOR_PASSWORD,
    KUBERNETES_CONTEXT: process.env.KUBERNETES_CONTEXT,
    KUBERNETES_KUBECONFIG_PATH: process.env.KUBERNETES_KUBECONFIG_PATH,
    CYCLOPS_CONFIG_PATH: process.env.CYCLOPS_CONFIG_PATH,
    TEST_HARNESS_ENABLED: process.env.TEST_HARNESS_ENABLED,
  },
});
