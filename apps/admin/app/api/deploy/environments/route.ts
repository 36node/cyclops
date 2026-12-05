import { nameSchema } from "@repo/services/deploy";
import z from "zod";

import {
  assertScope,
  createEnvironment,
  listEnvironments,
} from "@/features/deploy";
import { deployApi, readJsonBody, scopeOperator } from "@/lib/deploy-api";
import { parseOrThrow } from "@/lib/deploy-target-ref";

export const runtime = "nodejs";

const createSchema = z.object({
  id: nameSchema,
  // 只支持 helm（ADR-0003）；字段保留是为了兼容已有的调用方
  type: z.literal("helm").default("helm"),
  name: z.string().min(1).optional(),
});

export function GET(request: Request) {
  return deployApi(request, async () => ({
    environments: await listEnvironments(),
  }));
}

/** 登记集群并签发 agent 凭证（只有全局 token 可以） */
export function POST(request: Request) {
  return deployApi(
    request,
    async (scope) => {
      assertScope(scope);
      return {
        credential: await createEnvironment(
          parseOrThrow(createSchema, await readJsonBody(request)),
          scopeOperator(scope)
        ),
      };
    },
    201
  );
}
