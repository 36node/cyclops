import z from "zod";

import { runServiceAction } from "@/features/deploy";
import { deployApi, readJsonBody } from "@/lib/deploy-api";
import { parseOrThrow, targetRefSchema } from "@/lib/deploy-target-ref";

export const runtime = "nodejs";

const service = z.string().min(1).max(253);

const actionSchema = z.discriminatedUnion("action", [
  targetRefSchema.extend({ action: z.literal("restart"), service }),
  targetRefSchema.extend({
    action: z.literal("scale"),
    service,
    replicas: z.number().int().min(0).max(100),
  }),
  targetRefSchema.extend({
    action: z.literal("suspend"),
    service,
    suspended: z.boolean(),
  }),
]);

/** 对已部署应用的某个服务执行重启、扩缩容、CronJob 暂停 / 恢复 */
export function POST(request: Request) {
  return deployApi(request, async () => {
    await runServiceAction(
      parseOrThrow(actionSchema, await readJsonBody(request))
    );
    return { ok: true };
  });
}
