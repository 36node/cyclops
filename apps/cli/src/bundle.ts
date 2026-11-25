import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

import {
  type Manifest,
  manifestSchema,
  nameSchema,
  type Profile,
  profileSchema,
} from "@repo/agent-protocol";
import { parse } from "yaml";

/** 从应用仓库读出的 `.cyclops/` 目录内容 */
export type Bundle = {
  manifest: Manifest;
  values: Record<string, unknown>;
  compose?: string;
  profiles: Record<string, Profile>;
};

function readYaml(path: string): unknown {
  return parse(readFileSync(path, "utf8")) ?? {};
}

/** 读取并校验 `<repoDir>/.cyclops/`。 */
export function readBundle(repoDir: string): Bundle {
  const dir = join(repoDir, ".cyclops");
  const manifestPath = join(dir, "cyclops.yaml");
  if (!existsSync(manifestPath)) {
    throw new Error(`找不到 ${manifestPath}`);
  }
  const manifest = manifestSchema.parse(readYaml(manifestPath));

  const valuesPath = join(dir, "values.yaml");
  const values = existsSync(valuesPath)
    ? (readYaml(valuesPath) as Record<string, unknown>)
    : {};

  const composePath = join(dir, "compose.yaml");
  const compose = existsSync(composePath)
    ? readFileSync(composePath, "utf8")
    : undefined;
  if (manifest.type === "compose" && !compose) {
    throw new Error(`compose 应用需要 ${composePath}`);
  }
  if (manifest.type === "helm" && !manifest.chart) {
    throw new Error("helm 应用需要在 cyclops.yaml 里用 chart 指定 chart 目录");
  }

  const profiles: Record<string, Profile> = {};
  const envsDir = join(dir, "envs");
  if (existsSync(envsDir)) {
    for (const file of readdirSync(envsDir)) {
      if (file.endsWith(".yaml")) {
        profiles[basename(file, ".yaml")] = profileSchema.parse(
          readYaml(join(envsDir, file))
        );
      }
    }
  }
  if (Object.keys(profiles).length === 0) {
    throw new Error(`${envsDir} 下至少要有一个 <profile>.yaml`);
  }

  return { manifest, values, compose, profiles };
}

/** 把 `a.b.c=value` 写进 values，用于发布时注入镜像 tag 等 */
export function setValue(
  values: Record<string, unknown>,
  assignment: string
): void {
  const index = assignment.indexOf("=");
  if (index <= 0) {
    throw new Error(`--set 需要 key=value 形式: ${assignment}`);
  }
  const path = assignment.slice(0, index).split(".");
  const value = assignment.slice(index + 1);

  let node = values;
  for (const key of path.slice(0, -1)) {
    const next = node[key];
    if (typeof next !== "object" || next === null || Array.isArray(next)) {
      node[key] = {};
    }
    node = node[key] as Record<string, unknown>;
  }
  node[path.at(-1) as string] = value;
}

const SEMVER_PATTERN = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;

/** chart 版本必须是 semver；应用版本不是 semver 时放进预发布段 */
export function toChartVersion(version: string): string {
  if (SEMVER_PATTERN.test(version)) {
    return version;
  }
  return `0.0.0-${version.replace(/[^0-9A-Za-z-]/g, "-")}`;
}

/** `新名字=已有 profile`：复制一个 profile，用于动态命名的实例（如每个 PR 一个预览环境） */
export function addProfileAlias(
  profiles: Record<string, Profile>,
  alias: string
): void {
  const [name, source, ...rest] = alias.split("=");
  if (!(name && source) || rest.length > 0) {
    throw new Error(`--alias 需要 <新 profile>=<已有 profile> 形式: ${alias}`);
  }
  const profile = profiles[source];
  if (!profile) {
    throw new Error(`--alias 引用的 profile ${source} 不存在`);
  }
  // 已经有同名的 profile 文件时以文件为准，不覆盖（如 main 分支部署 uat 时用的是 envs/uat.yaml）
  if (profiles[name]) {
    return;
  }
  profiles[nameSchema.parse(name)] = structuredClone(profile);
}
