import z from "zod";

const configSchema = z.object({
  PORT: z.coerce.number().int().positive().default(9096),
  /** cyclops-web 校验 agent 凭证的接口，如 http://cyclops-web:3000/api/agent/verify */
  CYCLOPS_AUTH_URL: z.url(),
  /** 调上面接口用的 token，和 cyclops-web 的 GATEWAY_AUTH_TOKEN 一致 */
  CYCLOPS_AUTH_TOKEN: z.string().min(1),
  /** Prometheus 的 remote write 地址，如 http://prometheus:9090/api/v1/write */
  PROMETHEUS_REMOTE_WRITE_URL: z.url().optional(),
  PROMETHEUS_BASIC_AUTH: z.string().optional(),
  /** Loki 的 push 地址，如 http://loki-gateway.loki/loki/api/v1/push */
  LOKI_PUSH_URL: z.url().optional(),
  LOKI_BASIC_AUTH: z.string().optional(),
  /** Loki 多租户时写入的租户 */
  LOKI_TENANT: z.string().optional(),
  /** 单个请求体压缩后和解压后的上限 */
  MAX_BODY_BYTES: z.coerce.number().int().positive().default(8_000_000),
  MAX_DECODED_BYTES: z.coerce.number().int().positive().default(64_000_000),
  UPSTREAM_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
});

export type GatewayConfig = z.infer<typeof configSchema>;

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env
): GatewayConfig {
  return configSchema.parse(env);
}
