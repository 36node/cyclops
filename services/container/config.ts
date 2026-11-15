import { readFile, stat } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";

import { env } from "@repo/config";
import z from "zod";

const DEFAULT_CONTAINER_REGISTRY_CONFIG_PATH =
  "data/container-registry.config.json";

const containerRegistryProjectSchema = z.object({
  name: z.string().min(1),
  readonly: z.boolean().default(false),
});

const containerRegistryConfigSchema = z.object({
  projects: z.array(containerRegistryProjectSchema).default([]),
});

export type ContainerRegistryProjectConfig = z.infer<
  typeof containerRegistryProjectSchema
>;

type ContainerRegistryConfig = z.infer<typeof containerRegistryConfigSchema>;

function isEnoent(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ENOENT"
  );
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

function resolveConfigPath() {
  if (isAbsolute(env.CYCLOPS_CONTAINER_REGISTRY_CONFIG_PATH)) {
    return env.CYCLOPS_CONTAINER_REGISTRY_CONFIG_PATH;
  }

  return resolve(process.cwd(), env.CYCLOPS_CONTAINER_REGISTRY_CONFIG_PATH);
}

async function readConfigFile(configPath: string) {
  if (!(await isFile(configPath))) {
    throw new Error(
      `Container registry config path is not a file: ${configPath}`
    );
  }

  try {
    return await readFile(configPath, "utf8");
  } catch (error) {
    if (
      env.CYCLOPS_CONTAINER_REGISTRY_CONFIG_PATH !==
        DEFAULT_CONTAINER_REGISTRY_CONFIG_PATH ||
      !isEnoent(error)
    ) {
      throw error;
    }

    const adminConfigPath = join(
      process.cwd(),
      "apps/admin/data/container-registry.config.json"
    );

    return readFile(adminConfigPath, "utf8");
  }
}

async function loadContainerRegistryConfig(): Promise<ContainerRegistryConfig> {
  const configPath = resolveConfigPath();
  const rawConfig = await readConfigFile(configPath);
  const parsedConfig = JSON.parse(rawConfig);

  return containerRegistryConfigSchema.parse(parsedConfig);
}

let containerRegistryConfigCache: ContainerRegistryConfig | undefined;

export async function getContainerRegistryConfig() {
  containerRegistryConfigCache ??= await loadContainerRegistryConfig();
  return containerRegistryConfigCache;
}

export async function listConfiguredProjects() {
  const config = await getContainerRegistryConfig();
  return config.projects;
}

export async function getConfiguredProject(projectName: string) {
  const projects = await listConfiguredProjects();
  return projects.find((project) => project.name === projectName) ?? null;
}

export async function isConfiguredProject(projectName: string) {
  return (await getConfiguredProject(projectName)) !== null;
}

export async function isWritableProject(projectName: string) {
  const project = await getConfiguredProject(projectName);
  return project !== null && !project.readonly;
}
