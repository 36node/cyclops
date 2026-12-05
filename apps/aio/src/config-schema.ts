import z from "zod";

// ── Auth ────────────────────────────────────────────────────────────────────

const localAuthSchema = z.object({
  username: z.string().default("admin"),
  password: z.string().default("change-me"),
});

const stargateAuthSchema = z.object({
  endpoint: z.string().url(),
  apiKey: z.string(),
  jwtSecret: z.string(),
  jwtPublicKey: z.string().optional(),
});

const authSchema = z.object({
  mode: z.enum(["local", "stargate"]).default("local"),
  local: localAuthSchema,
  stargate: stargateAuthSchema.optional(),
});

// ── Database ────────────────────────────────────────────────────────────────

const databaseSchema = z.object({
  embedded: z.boolean().default(true),
  url: z
    .string()
    .default(
      "postgresql://postgres:123456@127.0.0.1:5432/cyclops-local?schema=public"
    ),
});

// ── Redis ───────────────────────────────────────────────────────────────────

const redisSchema = z.object({
  embedded: z.boolean().default(true),
  url: z.string().default("redis://127.0.0.1:6379"),
});

// ── Observability ───────────────────────────────────────────────────────────

const prometheusSchema = z.object({
  endpoint: z.string().default(""),
  timeoutMs: z.number().int().positive().default(5000),
});

const lokiSchema = z.object({
  endpoint: z.string().default(""),
  timeoutMs: z.number().int().positive().default(15_000),
  basicAuth: z.string().optional(),
});

const observabilitySchema = z.object({
  prometheus: prometheusSchema,
  loki: lokiSchema,
});

// ── Security ────────────────────────────────────────────────────────────────

const passwordRsaSchema = z.object({
  privateKeyPath: z.string().default(""),
  publicKeyPath: z.string().default(""),
  privateKey: z.string().optional(),
  publicKey: z.string().optional(),
});

const securitySchema = z.object({
  passwordRsa: passwordRsaSchema,
});

// ── Server ──────────────────────────────────────────────────────────────────

const serverSchema = z.object({
  port: z.coerce.number().int().positive().default(3000),
  hostname: z.string().default("0.0.0.0"),
});

// ── Root ────────────────────────────────────────────────────────────────────

// 旧配置文件里的 queue、harbor、admin 段不再使用：没有声明的字段会被忽略，不会报错
export const cyclopsConfigSchema = z.object({
  server: serverSchema,
  auth: authSchema,
  database: databaseSchema,
  redis: redisSchema,
  observability: observabilitySchema,
  security: securitySchema,
});

export type CyclopsConfig = z.infer<typeof cyclopsConfigSchema>;
