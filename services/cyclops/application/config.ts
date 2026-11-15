import z from "zod";

import { db } from "../db";
import { ApplicationConfigInvalidError } from "./errors";
import type { ApplicationConfig, ListApplicationsInput } from "./types";

const RequiredStringMessage = "不能为空";
const requiredString = () =>
  z.string({ error: RequiredStringMessage }).min(1, RequiredStringMessage);

export const applicationServiceSchema = z.object({
  name: requiredString(),
  type: z.enum(["Deployment", "StatefulSet", "CronJob"], {
    error: "必须是 Deployment、StatefulSet 或 CronJob",
  }),
});

export const extraVarInputSchema = z
  .object({
    type: requiredString(),
  })
  .passthrough();

export const extraVarSchema = z.object({
  default: requiredString(),
  input: extraVarInputSchema.optional(),
  label: requiredString().optional(),
  overridable: z.boolean().default(false),
});

export const externalHelmChartSchema = z.object({
  registry: requiredString(),
});

export const playbookSchema = z.object({
  externalHelmChart: externalHelmChartSchema.optional(),
  extraVars: z.record(z.string(), extraVarSchema).optional(),
  image: requiredString(),
  inventory: requiredString(),
  site: requiredString(),
  tag: requiredString(),
});

export const applicationConfigSchema = z.object({
  id: requiredString(),
  name: requiredString(),
  namespace: requiredString(),
  playbook: playbookSchema,
  services: z.array(applicationServiceSchema),
});

type ApplicationJsonInput = Parameters<
  typeof db.application.create
>[0]["data"]["playbook"];

export function toApplicationJsonInput(value: unknown): ApplicationJsonInput {
  return JSON.parse(JSON.stringify(value)) as ApplicationJsonInput;
}

export function toZodIssuePath(path: readonly PropertyKey[]) {
  return path.length > 0 ? path.map(String).join(".") : "root";
}

export function toZodIssueDetails(error: z.ZodError) {
  return Object.fromEntries(
    error.issues.map((issue) => [toZodIssuePath(issue.path), issue.message])
  );
}

export function parseApplicationConfig(input: unknown): ApplicationConfig {
  const result = applicationConfigSchema.safeParse(input);
  if (!result.success) {
    throw new ApplicationConfigInvalidError(toZodIssueDetails(result.error));
  }
  return result.data;
}

type ApplicationConfigRow = {
  id: string;
  name: string;
  namespace: string;
  playbook: unknown;
  services: unknown;
};

export function toApplicationConfig(row: ApplicationConfigRow) {
  return parseApplicationConfig({
    id: row.id,
    name: row.name,
    namespace: row.namespace,
    playbook: row.playbook,
    services: row.services,
  });
}

function toListApplicationConfig(row: ApplicationConfigRow) {
  try {
    return toApplicationConfig(row);
  } catch (error) {
    if (error instanceof ApplicationConfigInvalidError) {
      console.error("Skip invalid application config row", {
        applicationId: row.id,
        details: error.details,
      });
      return null;
    }
    throw error;
  }
}

function toListApplicationsWhere(filter: ListApplicationsInput["filter"]) {
  return {
    ...(filter?.id ? { id: filter.id } : {}),
    ...(filter?.namespace ? { namespace: filter.namespace } : {}),
  };
}

export async function listApplications(
  input: ListApplicationsInput = {}
): Promise<ApplicationConfig[]> {
  const where = toListApplicationsWhere(input.filter);
  const rows = await db.application.findMany({
    ...(Object.keys(where).length > 0 ? { where } : {}),
    orderBy: { name: "asc" },
  });
  return rows
    .map(toListApplicationConfig)
    .filter((application): application is ApplicationConfig => !!application);
}

export async function getApplicationConfig(appId: string) {
  const row = await db.application.findUnique({ where: { id: appId } });
  return row ? toApplicationConfig(row) : null;
}
