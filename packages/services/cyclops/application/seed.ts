import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import z from "zod";

import { db } from "../db";
import {
  applicationConfigSchema,
  playbookSchema,
  toApplicationConfig,
  toApplicationJsonInput,
} from "./config";

const seedPlaybookSchema = playbookSchema
  .omit({ inventory: true })
  .extend({ inventory: z.string().min(1).optional() });

const seedApplicationSchema = applicationConfigSchema.extend({
  playbook: seedPlaybookSchema,
});

const seedConfigFileSchema = z.object({
  applications: z.array(seedApplicationSchema),
  inventory: z.string().min(1).optional(),
});

function getRepoRoot() {
  return resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
}

export function resolveApplicationConfigSeedPath(configPath?: string) {
  const repoRoot = getRepoRoot();
  const candidate =
    configPath ??
    process.env.CYCLOPS_APP_CONFIG_PATH ??
    "apps/admin/data/app.config.json";

  return isAbsolute(candidate) ? candidate : resolve(repoRoot, candidate);
}

export async function seedApplicationsFromConfigFile(configPath?: string) {
  const resolvedConfigPath = resolveApplicationConfigSeedPath(configPath);
  const rawConfig = await readFile(resolvedConfigPath, "utf8");
  const parsedConfig = seedConfigFileSchema.parse(JSON.parse(rawConfig));

  const applications = parsedConfig.applications.map((application) => {
    const inventory = application.playbook.inventory ?? parsedConfig.inventory;
    if (!inventory) {
      throw new Error(
        `Application ${application.id} is missing playbook.inventory`
      );
    }

    return applicationConfigSchema.parse({
      ...application,
      playbook: {
        ...application.playbook,
        inventory,
      },
    });
  });

  const rows = await db.$transaction(
    applications.map((application) =>
      db.application.upsert({
        create: {
          id: application.id,
          name: application.name,
          namespace: application.namespace,
          playbook: toApplicationJsonInput(application.playbook),
          services: toApplicationJsonInput(application.services),
        },
        update: {
          name: application.name,
          namespace: application.namespace,
          playbook: toApplicationJsonInput(application.playbook),
          services: toApplicationJsonInput(application.services),
        },
        where: { id: application.id },
      })
    )
  );

  return {
    applications: rows.map(toApplicationConfig),
    configPath: resolvedConfigPath,
  };
}
