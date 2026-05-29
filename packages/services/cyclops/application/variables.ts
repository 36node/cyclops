import z from "zod";

import { db, TaskStatus, TaskType } from "../db";
import { getApplicationConfig } from "./config";
import {
  ApplicationNotFoundError,
  ApplicationVariableEmptyError,
  ApplicationVariableNotOverridableError,
  ApplicationVariableUnknownError,
} from "./errors";
import type {
  ApplicationExtraVarConfig,
  ApplicationVariableField,
  ApplicationVariableOverrides,
  ApplicationVariablesDetail,
} from "./types";

type DeployVariableMode = "inherit" | "reset";

const extraVarsJsonSchema = z.record(z.string(), z.string());

function defaultExtraVars(
  extraVars: Record<string, ApplicationExtraVarConfig> | undefined
) {
  const defaults: Record<string, string> = {};
  for (const [key, config] of Object.entries(extraVars ?? {})) {
    defaults[key] = config.default;
  }
  return defaults;
}

function filterConfiguredExtraVars(
  values: Record<string, string>,
  extraVars: Record<string, ApplicationExtraVarConfig> | undefined
) {
  const filtered: Record<string, string> = {};
  for (const key of Object.keys(extraVars ?? {})) {
    const config = extraVars?.[key];
    const value = values[key];
    if (!(config?.overridable && typeof value === "string")) {
      continue;
    }
    filtered[key] = value;
  }
  return filtered;
}

function findLatestSuccessfulApplicationDeployTask(appId: string) {
  return db.task.findFirst({
    orderBy: { createdAt: "desc" },
    select: { parameters: true },
    where: {
      parameters: { path: ["applicationId"], equals: appId },
      status: TaskStatus.SUCCEEDED,
      type: TaskType.ANSIBLE_PLAYBOOK_APPLY,
    },
  });
}

async function getLastSuccessfulDeployExtraVars(appId: string) {
  const task = await findLatestSuccessfulApplicationDeployTask(appId);
  const parameters = task?.parameters;
  if (!(parameters && typeof parameters === "object")) {
    return {};
  }

  const rawExtraVarsJson = (parameters as Record<string, unknown>)
    .extraVarsJson;
  if (typeof rawExtraVarsJson !== "string") {
    return {};
  }

  try {
    return extraVarsJsonSchema.parse(JSON.parse(rawExtraVarsJson));
  } catch {
    return {};
  }
}

function normalizeOverrides(
  overrides: ApplicationVariableOverrides | undefined,
  extraVars: Record<string, ApplicationExtraVarConfig> | undefined
) {
  const normalized: Record<string, string> = {};
  for (const [key, rawValue] of Object.entries(overrides ?? {})) {
    const config = extraVars?.[key];
    if (!config) {
      throw new ApplicationVariableUnknownError(key);
    }
    if (!config.overridable) {
      throw new ApplicationVariableNotOverridableError(key);
    }

    const value = rawValue?.trim();
    if (!value) {
      continue;
    }
    normalized[key] = value;
  }
  return normalized;
}

function assertNonBlankExtraVars(values: Record<string, string>) {
  for (const [key, value] of Object.entries(values)) {
    if (!value.trim()) {
      throw new ApplicationVariableEmptyError(key);
    }
  }
}

function toOverrideFields(
  extraVars: Record<string, ApplicationExtraVarConfig> | undefined,
  currentValues: Record<string, string>
): ApplicationVariableField[] {
  return Object.entries(extraVars ?? {})
    .filter(([, config]) => config.overridable)
    .map(([key, config]) => ({
      currentValue: currentValues[key] ?? config.default,
      defaultValue: currentValues[key] ?? config.default,
      input: config.input,
      key,
      label: config.label ?? key,
      overridable: config.overridable,
    }));
}

export async function resolveApplicationDeployExtraVars({
  appId,
  mode = "inherit",
  overrides,
}: {
  appId: string;
  mode?: DeployVariableMode;
  overrides?: ApplicationVariableOverrides;
}): Promise<Record<string, string>> {
  const application = await getApplicationConfig(appId);
  if (!application) {
    throw new ApplicationNotFoundError();
  }

  const { extraVars } = application.playbook;
  const defaults = defaultExtraVars(extraVars);
  const inherited =
    mode === "reset"
      ? {}
      : filterConfiguredExtraVars(
          await getLastSuccessfulDeployExtraVars(appId),
          extraVars
        );
  const submitted =
    mode === "reset" ? {} : normalizeOverrides(overrides, extraVars);

  const result = {
    ...defaults,
    ...inherited,
    ...submitted,
  };
  assertNonBlankExtraVars(result);
  return result;
}

export async function getApplicationVariablesDetail(
  appId: string
): Promise<ApplicationVariablesDetail | null> {
  const application = await getApplicationConfig(appId);
  if (!application) {
    return null;
  }

  const currentValues = await resolveApplicationDeployExtraVars({ appId });

  return {
    applicationName: application.name,
    id: application.id,
    site: application.playbook.site,
    variables: toOverrideFields(application.playbook.extraVars, currentValues),
  };
}

function toPlaybookTaskParameters(
  parameters: unknown
): Record<string, unknown> | null {
  if (!(parameters && typeof parameters === "object")) {
    return null;
  }
  return parameters as Record<string, unknown>;
}

function indexLatestPlaybookTaskByApplicationId(
  tasks: { parameters: unknown }[]
): Map<string, Record<string, unknown> | null> {
  const latestByApplicationId = new Map<
    string,
    Record<string, unknown> | null
  >();
  for (const task of tasks) {
    const record = toPlaybookTaskParameters(task.parameters);
    if (!record || typeof record.applicationId !== "string") {
      continue;
    }
    if (latestByApplicationId.has(record.applicationId)) {
      continue;
    }
    latestByApplicationId.set(
      record.applicationId,
      record.action === "uninstall" ? null : record
    );
  }
  return latestByApplicationId;
}

function countPlaybookTagRefs(
  records: Iterable<Record<string, unknown> | null>,
  tagSet: Set<string>
) {
  const refCounts = new Map<string, number>();
  for (const record of records) {
    const tag = typeof record?.tag === "string" ? record.tag : "";
    if (!tagSet.has(tag)) {
      continue;
    }
    refCounts.set(tag, (refCounts.get(tag) ?? 0) + 1);
  }
  return refCounts;
}

export async function getPlaybookImageTagRefCounts({
  image,
  tags,
}: {
  image: string;
  tags: string[];
}): Promise<Record<string, number>> {
  if (tags.length === 0) {
    return {};
  }

  const tagSet = new Set(tags);
  const tasks = await db.task.findMany({
    orderBy: { createdAt: "desc" },
    select: { parameters: true },
    where: {
      parameters: { path: ["image"], equals: image },
      status: TaskStatus.SUCCEEDED,
      type: TaskType.ANSIBLE_PLAYBOOK_APPLY,
    },
  });

  const latestByApplicationId = indexLatestPlaybookTaskByApplicationId(tasks);
  const refCounts = countPlaybookTagRefs(
    latestByApplicationId.values(),
    tagSet
  );

  return Object.fromEntries(tags.map((tag) => [tag, refCounts.get(tag) ?? 0]));
}
