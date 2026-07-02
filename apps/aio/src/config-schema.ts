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

// ── Queue ───────────────────────────────────────────────────────────────────

const queueSchema = z.object({
  name: z.string().default("cyclops"),
});

// ── Harbor ──────────────────────────────────────────────────────────────────

const harborSchema = z.object({
  endpoint: z.string().default(""),
  host: z.string().default(""),
  username: z.string().default(""),
  password: z.string().default(""),
});

// ── Kubernetes ──────────────────────────────────────────────────────────────

const kubernetesSchema = z.object({
  kubeconfigPath: z.string().default(""),
  context: z.string().optional(),
});

// ── Seed ────────────────────────────────────────────────────────────────────

const seedApplicationsSchema = z.object({
  enabled: z.boolean().default(false),
  configPath: z.string().default("/etc/cyclops/app.config.json"),
  mode: z.enum(["upsert"]).default("upsert"),
});

const seedSchema = z.object({
  applications: seedApplicationsSchema,
});

// ── Runner ──────────────────────────────────────────────────────────────────

const runnerAnsibleSchema = z.object({
  executor: z.enum(["container", "local"]).default("container"),
  playbookRoot: z.string().optional(),
  vaultPasswordFile: z.string().default(""),
});

const runnerSchema = z.object({
  ansible: runnerAnsibleSchema,
});

// ── Admin ───────────────────────────────────────────────────────────────────

const adminSchema = z.object({
  containerRegistryConfigPath: z
    .string()
    .default("data/container-registry.config.json"),
  uploadSizeLimit: z.string().default("100mb"),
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

export const cyclopsConfigSchema = z.object({
  server: serverSchema,
  auth: authSchema,
  database: databaseSchema,
  redis: redisSchema,
  queue: queueSchema,
  harbor: harborSchema,
  kubernetes: kubernetesSchema,
  seed: seedSchema,
  runner: runnerSchema,
  admin: adminSchema,
  observability: observabilitySchema,
  security: securitySchema,
});

export type CyclopsConfig = z.infer<typeof cyclopsConfigSchema>;
