import type { Manifest } from "@repo/agent-protocol";
import { db, type Prisma, type Release } from "@repo/db";

import { audit } from "./audit";
import { VariableInvalidError } from "./errors";
import { getReleaseOrThrow } from "./release";
import type { TargetVariable, VariableValue } from "./types";

type TargetKey = { appId: string; environmentId: string; profile: string };

function variablesOf(release: Release): Manifest["variables"] {
  return ((release.manifest as Manifest | null)?.variables ??
    {}) as Manifest["variables"];
}

/** 把界面传来的值转成变量默认值的类型（界面上都是字符串） */
function coerce(
  name: string,
  value: unknown,
  sample: VariableValue
): VariableValue {
  if (typeof sample === "number") {
    const parsed = typeof value === "number" ? value : Number(value);
    if (value === "" || Number.isNaN(parsed)) {
      throw new VariableInvalidError(`变量 ${name} 需要是数字`);
    }
    return parsed;
  }
  if (typeof sample === "boolean") {
    if (value === true || value === "true") {
      return true;
    }
    if (value === false || value === "false") {
      return false;
    }
    throw new VariableInvalidError(`变量 ${name} 需要是 true 或 false`);
  }
  if (typeof value !== "string" || value === "") {
    throw new VariableInvalidError(`变量 ${name} 不能为空`);
  }
  return value;
}

export async function getOverrides(
  key: TargetKey
): Promise<Record<string, VariableValue>> {
  const config = await db.targetConfig.findUnique({
    where: { appId_environmentId_profile: key },
  });
  return (config?.overrides ?? {}) as Record<string, VariableValue>;
}

/** 只保留当前版本里仍然存在且允许覆盖的变量：版本升级后清单变了，旧的覆盖不能再生效 */
export function applicableOverrides(
  release: Release,
  overrides: Record<string, VariableValue>
): Record<string, VariableValue> {
  const variables = variablesOf(release);
  return Object.fromEntries(
    Object.entries(overrides).filter(([name]) => variables[name]?.overridable)
  );
}

/** 应用在某个集群上的变量：清单里的声明加上当前的覆盖值 */
export async function listTargetVariables(
  key: TargetKey
): Promise<TargetVariable[]> {
  const release = await getReleaseOrThrow(key.appId);
  const overrides = await getOverrides(key);
  return Object.entries(variablesOf(release)).map(([name, variable]) => ({
    name,
    label: variable.label ?? name,
    default: variable.default,
    overridable: variable.overridable,
    value: variable.overridable ? (overrides[name] ?? null) : null,
  }));
}

/** 保存变量覆盖。值为 null 或空表示恢复默认。下次部署时生效。 */
export async function setTargetVariables(
  key: TargetKey,
  values: Record<string, unknown>,
  operator?: string
): Promise<TargetVariable[]> {
  const release = await getReleaseOrThrow(key.appId);
  const variables = variablesOf(release);
  const overrides: Record<string, VariableValue> = {};

  for (const [name, value] of Object.entries(values)) {
    const variable = variables[name];
    if (!variable) {
      throw new VariableInvalidError(`应用没有声明变量 ${name}`);
    }
    if (!variable.overridable) {
      throw new VariableInvalidError(`变量 ${name} 不允许覆盖`);
    }
    if (value === null || value === undefined || value === "") {
      continue;
    }
    overrides[name] = coerce(name, value, variable.default);
  }

  const data = {
    overrides: overrides as Prisma.InputJsonValue,
    updatedBy: operator,
  };
  await db.targetConfig.upsert({
    where: { appId_environmentId_profile: key },
    create: { ...key, ...data },
    update: data,
  });
  await audit(
    "deployment-variables",
    `${key.appId}/${key.environmentId}/${key.profile}`,
    "update",
    operator
  );
  return await listTargetVariables(key);
}

/** 按 `a.b.c` 路径写入 values（helm 应用的变量名就是 values 路径） */
export function setValuePath(
  values: Record<string, unknown>,
  path: string,
  value: unknown
): void {
  const keys = path.split(".");
  let node = values;
  for (const key of keys.slice(0, -1)) {
    const next = node[key];
    if (typeof next !== "object" || next === null || Array.isArray(next)) {
      node[key] = {};
    }
    node = node[key] as Record<string, unknown>;
  }
  node[keys.at(-1) as string] = value;
}
