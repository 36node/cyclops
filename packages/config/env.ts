import { createEnv } from "@t3-oss/env-nextjs";
import z from "zod";

export const env = createEnv({
  server: {
    PROMETHEUS_ENDPOINT: z
      .url()
      .default("http://prometheus-kube-prometheus-prometheus.monitoring:9090"),
    PROMETHEUS_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
    REDIS_URL: z.url().default("redis://localhost:6379"),
    CYCLOPS_AUTH_MODE: z.enum(["stargate", "local"]).default("stargate"),
    LOCAL_USERNAME: z.string().default("admin"),
    LOCAL_PASSWORD: z.string().default("cyclops@36node"),
    STARGATE_ENDPOINT: z.url().default("https://cyclops-uat-auth.36node.com"),
    STARGATE_API_KEY: z.string().default("abcdefg"),
    STARGATE_JWT_PUBLIC_KEY: z.string().optional(),
    STARGATE_JWT_SECRET: z.string().default("abcdefg"),
    WEBHOOK_TOKEN_ENCRYPTION_KEY: z
      .string()
      .min(32)
      .default("dev-only-webhook-token-encryption-key-do-not-use-in-prod"),
    HARBOR_ENDPOINT: z.url().default("https://harbor.36node.com/api/v2.0"),
    HARBOR_HOST: z.string().default("harbor.36node.com"),
    HARBOR_USERNAME: z.string().min(1).default("robot$cyclops-test-deployer"),
    HARBOR_PASSWORD: z.string().optional(),
    KUBERNETES_CONTEXT: z.string().optional(),
    KUBERNETES_KUBECONFIG_PATH: z
      .string()
      .default("data/kube_config.placeholder"),
    LOKI_ENDPOINT: z.url().default("http://loki-gateway.loki"),
    LOKI_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
    LOKI_BASIC_AUTH: z.string().optional(),
    LOKI_TAIL_SSE_HEARTBEAT_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(15_000),
    LOKI_TAIL_SSE_MAX_AGE_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(30 * 60 * 1000),
    CYCLOPS_APP_CONFIG_PATH: z
      .string()
      .default("apps/admin/data/app.config.json"),
    CYCLOPS_CONTAINER_REGISTRY_CONFIG_PATH: z
      .string()
      .default("data/container-registry.config.json"),
    CYCLOPS_MESSAGE_STREAM_CONFIG_PATH: z
      .string()
      .default("data/message-stream.config.json"),
    TEST_HARNESS_ENABLED: z.coerce.boolean().default(false),
    SHARE_PATH: z.string().default("/var/lib/cyclops/shared"),
    MQTT_BROKER_URL: z.string().default("mqtt://localhost:1883"),
    MQTT_USERNAME: z.string().optional(),
    MQTT_PASSWORD: z.string().optional(),
    MQTT_CLIENT_ID: z.string().optional(),
    /** EMQX 回调 cyclops 做认证和授权时带的 token，两边配成一样 */
    MQTT_AUTH_HOOK_TOKEN: z.string().min(20).optional(),
  },
  runtimeEnv: {
    PROMETHEUS_ENDPOINT: process.env.PROMETHEUS_ENDPOINT,
    PROMETHEUS_TIMEOUT_MS: process.env.PROMETHEUS_TIMEOUT_MS,
    REDIS_URL: process.env.REDIS_URL,
    CYCLOPS_AUTH_MODE: process.env.CYCLOPS_AUTH_MODE,
    LOCAL_USERNAME: process.env.LOCAL_USERNAME,
    LOCAL_PASSWORD: process.env.LOCAL_PASSWORD,
    STARGATE_ENDPOINT: process.env.STARGATE_ENDPOINT,
    STARGATE_API_KEY: process.env.STARGATE_API_KEY,
    STARGATE_JWT_PUBLIC_KEY: process.env.STARGATE_JWT_PUBLIC_KEY,
    STARGATE_JWT_SECRET: process.env.STARGATE_JWT_SECRET,
    WEBHOOK_TOKEN_ENCRYPTION_KEY: process.env.WEBHOOK_TOKEN_ENCRYPTION_KEY,
    HARBOR_ENDPOINT: process.env.HARBOR_ENDPOINT,
    HARBOR_HOST: process.env.HARBOR_HOST,
    HARBOR_USERNAME: process.env.HARBOR_USERNAME,
    HARBOR_PASSWORD: process.env.HARBOR_PASSWORD,
    KUBERNETES_CONTEXT: process.env.KUBERNETES_CONTEXT,
    KUBERNETES_KUBECONFIG_PATH: process.env.KUBERNETES_KUBECONFIG_PATH,
    LOKI_ENDPOINT: process.env.LOKI_ENDPOINT,
    LOKI_TIMEOUT_MS: process.env.LOKI_TIMEOUT_MS,
    LOKI_BASIC_AUTH: process.env.LOKI_BASIC_AUTH,
    LOKI_TAIL_SSE_HEARTBEAT_MS: process.env.LOKI_TAIL_SSE_HEARTBEAT_MS,
    LOKI_TAIL_SSE_MAX_AGE_MS: process.env.LOKI_TAIL_SSE_MAX_AGE_MS,
    CYCLOPS_APP_CONFIG_PATH: process.env.CYCLOPS_APP_CONFIG_PATH,
    CYCLOPS_CONTAINER_REGISTRY_CONFIG_PATH:
      process.env.CYCLOPS_CONTAINER_REGISTRY_CONFIG_PATH,
    CYCLOPS_MESSAGE_STREAM_CONFIG_PATH:
      process.env.CYCLOPS_MESSAGE_STREAM_CONFIG_PATH,
    TEST_HARNESS_ENABLED: process.env.TEST_HARNESS_ENABLED,
    SHARE_PATH: process.env.SHARE_PATH,
    MQTT_BROKER_URL: process.env.MQTT_BROKER_URL,
    MQTT_USERNAME: process.env.MQTT_USERNAME,
    MQTT_PASSWORD: process.env.MQTT_PASSWORD,
    MQTT_CLIENT_ID: process.env.MQTT_CLIENT_ID,
    MQTT_AUTH_HOOK_TOKEN: process.env.MQTT_AUTH_HOOK_TOKEN,
  },
});
