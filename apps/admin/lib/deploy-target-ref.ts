import "server-only";

import { nameSchema, ReleaseInvalidError } from "@repo/services/deploy";
import z from "zod";

/** 「应用 × 环境 × profile」，部署 API 里定位一个已部署目标的方式 */
export const targetRefSchema = z.object({
  appId: nameSchema,
  environmentId: nameSchema,
  profile: nameSchema,
});

export function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ReleaseInvalidError(
      `请求不合法: ${issue?.path.join(".") ?? ""} ${issue?.message ?? ""}`
    );
  }
  return parsed.data;
}
