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
  type: z.enum(["helm", "compose"]),
  name: z.string().min(1).optional(),
});

export function GET(request: Request) {
  return deployApi(request, async () => ({
    environments: await listEnvironments(),
  }));
}

/** 登记环境并签发 agent 凭证（只有全局 token 可以） */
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
