import z from "zod";

import { agentTypeSchema, nameSchema } from "./schema";
import { secretNameSchema } from "./secret";

/**
 * 应用仓库 `.cyclops/` 目录的格式（ADR-0002 第 2 条），以及发布版本时
 * CLI 提交给 cyclops 的内容。
 *
 *   .cyclops/
 *     cyclops.yaml        本文件描述的清单
 *     values.yaml         helm：基础 values
 *     envs/<profile>.yaml 每个 profile 的覆盖
 */

const serviceSchema = z.object({
  name: z.string().min(1),
  type: z.enum([
    "deployment",
    "statefulset",
    "daemonset",
    "cronjob",
    "service",
  ]),
});

const variableSchema = z.object({
  default: z.union([z.string(), z.number(), z.boolean()]),
  overridable: z.boolean().default(false),
  label: z.string().optional(),
  input: z.string().optional(),
});

export const manifestSchema = z.object({
  type: agentTypeSchema,
  id: nameSchema,
  name: z.string().min(1),
  /** helm：chart 目录，相对仓库根目录 */
  chart: z.string().min(1).optional(),
  /** 受管服务白名单 */
  services: z.array(serviceSchema).default([]),
  /** 可在界面覆盖的参数，key 是 values 路径 */
  variables: z.record(z.string(), variableSchema).default({}),
  /**
   * 应用需要的 Secret 的变量名。值不在仓库里：在 cyclops 界面里按集群录入，只存在目标集群。
   * 部署时缺少任何一个都会被拒绝
   */
  secrets: z.array(secretNameSchema).max(200).default([]),
});
export type Manifest = z.infer<typeof manifestSchema>;

/** `.cyclops/envs/<profile>.yaml` */
export const profileSchema = z.object({
  /** helm：release 名，默认 <id>-<profile> */
  release: nameSchema.optional(),
  /** helm：namespace，默认 <id>-<profile> */
  namespace: nameSchema.optional(),
  /** helm：覆盖基础 values */
  values: z.record(z.string(), z.unknown()).default({}),
  /**
   * 这个 profile 是发布时用 --alias 从哪个 profile 复制来的（每个 PR 一个预览实例）。
   * 部署时它的 Secret 从来源 profile 在同一个集群里的 Secret 复制，卸载时一起删掉
   */
  aliasOf: nameSchema.optional(),
});
export type Profile = z.infer<typeof profileSchema>;

/** CLI 发布版本时提交的内容 */
export const releaseInputSchema = z
  .object({
    manifest: manifestSchema,
    version: z
      .string()
      .regex(/^[0-9A-Za-z][0-9A-Za-z.+-]{0,62}$/, "版本号不合法"),
    chart: z
      .object({
        ref: z.string().regex(/^oci:\/\/[\w.\-:/]+$/),
        version: z.string().min(1),
      })
      .optional(),
    values: z.record(z.string(), z.unknown()).default({}),
    profiles: z.record(nameSchema, profileSchema).default({}),
  })
  .superRefine((input, ctx) => {
    if (input.manifest.type === "helm" && !input.chart) {
      ctx.addIssue({ code: "custom", message: "helm 应用必须提供 chart" });
    }
  });
export type ReleaseInput = z.infer<typeof releaseInputSchema>;

/** 深合并 values：对象递归合并，其余（含数组）整体覆盖 */
export function mergeValues(
  base: Record<string, unknown>,
  override: Record<string, unknown>
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const current = result[key];
    if (isPlainObject(current) && isPlainObject(value)) {
      result[key] = mergeValues(current, value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
