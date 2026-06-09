import { readFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";

import z from "zod";

import { env } from "../../env";
import type { ApplicationConfig } from "./types";

const applicationServiceSchema = z.object({
  name: z.string().min(1),
  type: z.enum(["Deployment", "StatefulSet", "CronJob"]),
});

const extraVarInputSchema = z
  .object({
    type: z.string().min(1),
  })
  .passthrough();

const extraVarSchema = z.object({
  default: z.string().min(1),
  input: extraVarInputSchema.optional(),
  label: z.string().min(1).optional(),
  overridable: z.boolean().default(false),
});

const externalHelmChartSchema = z.object({
  registry: z.string().min(1),
});

const playbookSchema = z.object({
  externalHelmChart: externalHelmChartSchema.optional(),
  extraVars: z.record(z.string(), extraVarSchema).optional(),
  image: z.string().min(1),
  site: z.string().min(1),
  tag: z.string().min(1),
});

const applicationSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  namespace: z.string().min(1),
  playbook: playbookSchema,
  services: z.array(applicationServiceSchema),
});

const cyclopsConfigSchema = z.object({
  applications: z.array(applicationSchema),
  inventory: z.string().min(1),
});

type CyclopsConfig = z.infer<typeof cyclopsConfigSchema>;

const resolveConfigPath = () => {
  if (isAbsolute(env.CYCLOPS_APP_CONFIG_PATH)) {
    return env.CYCLOPS_APP_CONFIG_PATH;
  }
  return resolve(process.cwd(), env.CYCLOPS_APP_CONFIG_PATH);
};

const readConfigFile = async (configPath: string) => {
  try {
    return await readFile(configPath, "utf8");
  } catch (error) {
    if (env.CYCLOPS_APP_CONFIG_PATH !== "data/app.config.json") {
      throw error;
    }

    const adminConfigPath = join(
      process.cwd(),
      "apps/admin/data/app.config.json"
    );
    return readFile(adminConfigPath, "utf8");
  }
};

const loadCyclopsConfig = async (): Promise<CyclopsConfig> => {
  const configPath = resolveConfigPath();
  const rawConfig = await readConfigFile(configPath);
  const parsedConfig = JSON.parse(rawConfig);

  return cyclopsConfigSchema.parse(parsedConfig);
};

let cyclopsConfigCache: CyclopsConfig | undefined;

export async function getCyclopsConfig() {
  cyclopsConfigCache ??= await loadCyclopsConfig();
  return cyclopsConfigCache;
}

export async function listApplications(): Promise<ApplicationConfig[]> {
  const config = await getCyclopsConfig();
  return config.applications;
}

export async function getApplicationConfig(appId: string) {
  const applications = await listApplications();
  return applications.find((application) => application.id === appId) ?? null;
}
