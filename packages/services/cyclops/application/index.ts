import { readFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";

import z from "zod";

import { env } from "../../env";

const applicationServiceSchema = z.object({
  type: z.enum(["Deployment", "StatefulSet", "CronJob", "Job"]),
  name: z.string().min(1),
});

const applicationSchema = z.object({
  site: z.string().min(1),
  name: z.string().min(1),
  namespace: z.string().min(1),
  services: z.array(applicationServiceSchema),
});

const cyclopsConfigSchema = z.object({
  inventory: z.string().min(1),
  applications: z.array(applicationSchema),
});

type CyclopsConfig = z.infer<typeof cyclopsConfigSchema>;

const resolveConfigPath = () => {
  if (isAbsolute(env.CYCLOPS_CONFIG_PATH)) {
    return env.CYCLOPS_CONFIG_PATH;
  }
  return resolve(process.cwd(), env.CYCLOPS_CONFIG_PATH);
};

const readConfigFile = async (configPath: string) => {
  try {
    return await readFile(configPath, "utf8");
  } catch (error) {
    if (env.CYCLOPS_CONFIG_PATH !== "data/config.json") {
      throw error;
    }

    const adminConfigPath = join(process.cwd(), "apps/admin/data/config.json");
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
const getCyclopsConfig = async () => {
  if (!cyclopsConfigCache) {
    cyclopsConfigCache = await loadCyclopsConfig();
  }

  return cyclopsConfigCache;
};

export async function listApplications() {
  const config = await getCyclopsConfig();
  return config.applications;
}
