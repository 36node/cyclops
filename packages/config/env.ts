import { createEnv } from "@t3-oss/env-nextjs";
import z from "zod";

export const env = createEnv({
  server: {
    REGISTRY_CREDENTIAL_KEYS: z.string().optional(),
    REGISTRY_CREDENTIAL_ACTIVE_KEY: z.string().default("v1"),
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
    STARGATE_NAMESPACE: z
      .string()
      .regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/)
      .optional(),
    CYCLOPS_ORIGIN: z.url().default("http://localhost:3000"),
    CYCLOPS_ADMIN_ACCOUNT_IDS: z
      .string()
      .default("")
      .transform((value) =>
        value
          .split(",")
          .map((id) => id.trim())
          .filter(Boolean)
      ),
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
    TEST_HARNESS_ENABLED: z.coerce.boolean().default(false),
    MQTT_BROKER_URL: z.string().default("ws://localhost:8083/mqtt"),
    /** cyclops 自己连 broker 的用户名，也是它签给自己的 token 的 sub */
    MQTT_USERNAME: z.string().min(1).default("cyclops"),
    /** 弃用：只给过渡期 EMQX 的 HTTP 认证回调校验服务账号用（ADR-0008） */
    MQTT_PASSWORD: z.string().optional(),
    /** 签 MQTT JWT（HS256）的密钥，和 EMQX 的 JWT 认证配成一样。不设置就连不上 broker */
    MQTT_JWT_SECRET: z.string().min(1).optional(),
    /** MQTT topic 前缀：<root>/env/<集群 id>/…。共用一个 broker 的多套 cyclops 用不同的前缀 */
    MQTT_TOPIC_ROOT: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{0,62}$/)
      .default("cyclops"),
    /** gateway 回调 cyclops 校验 agent 凭证时带的 token（过渡期 EMQX 的 HTTP 回调也用它） */
    GATEWAY_AUTH_TOKEN: z.string().min(20).optional(),
    /** 弃用：GATEWAY_AUTH_TOKEN 的旧名，没设置新名时仍然认 */
    MQTT_AUTH_HOOK_TOKEN: z.string().min(20).optional(),
    /**
     * 管理集群（cyclops 查询的这个 Prometheus 所在的集群）的集群 id。
     * 设置后，并且一共有不止一个集群时，监控页面按集群查询；
     * 管理集群自己的数据没有 cluster 标签，选中这个 id 时同时匹配没有标签的数据。
     * 不设置时监控页面不加集群条件（和以前一样）。
     */
    CYCLOPS_LOCAL_CLUSTER_ID: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{0,62}$/)
      .optional(),
  },
  runtimeEnv: {
    REGISTRY_CREDENTIAL_KEYS: process.env.REGISTRY_CREDENTIAL_KEYS,
    REGISTRY_CREDENTIAL_ACTIVE_KEY: process.env.REGISTRY_CREDENTIAL_ACTIVE_KEY,
    CYCLOPS_LOCAL_CLUSTER_ID: process.env.CYCLOPS_LOCAL_CLUSTER_ID,
    PROMETHEUS_ENDPOINT: process.env.PROMETHEUS_ENDPOINT,
    PROMETHEUS_TIMEOUT_MS: process.env.PROMETHEUS_TIMEOUT_MS,
    REDIS_URL: process.env.REDIS_URL,
    CYCLOPS_AUTH_MODE: process.env.CYCLOPS_AUTH_MODE,
    LOCAL_USERNAME: process.env.LOCAL_USERNAME,
    LOCAL_PASSWORD: process.env.LOCAL_PASSWORD,
    STARGATE_ENDPOINT: process.env.STARGATE_ENDPOINT,
    STARGATE_API_KEY: process.env.STARGATE_API_KEY,
    STARGATE_NAMESPACE: process.env.STARGATE_NAMESPACE,
    CYCLOPS_ORIGIN: process.env.CYCLOPS_ORIGIN,
    CYCLOPS_ADMIN_ACCOUNT_IDS: process.env.CYCLOPS_ADMIN_ACCOUNT_IDS,
    LOKI_ENDPOINT: process.env.LOKI_ENDPOINT,
    LOKI_TIMEOUT_MS: process.env.LOKI_TIMEOUT_MS,
    LOKI_BASIC_AUTH: process.env.LOKI_BASIC_AUTH,
    LOKI_TAIL_SSE_HEARTBEAT_MS: process.env.LOKI_TAIL_SSE_HEARTBEAT_MS,
    LOKI_TAIL_SSE_MAX_AGE_MS: process.env.LOKI_TAIL_SSE_MAX_AGE_MS,
    TEST_HARNESS_ENABLED: process.env.TEST_HARNESS_ENABLED,
    MQTT_BROKER_URL: process.env.MQTT_BROKER_URL,
    MQTT_USERNAME: process.env.MQTT_USERNAME,
    MQTT_PASSWORD: process.env.MQTT_PASSWORD,
    MQTT_JWT_SECRET: process.env.MQTT_JWT_SECRET,
    MQTT_TOPIC_ROOT: process.env.MQTT_TOPIC_ROOT,
    GATEWAY_AUTH_TOKEN: process.env.GATEWAY_AUTH_TOKEN,
    MQTT_AUTH_HOOK_TOKEN: process.env.MQTT_AUTH_HOOK_TOKEN,
  },
});
