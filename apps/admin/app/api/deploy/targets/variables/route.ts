import z from "zod";

import {
  assertScope,
  listTargetVariables,
  setTargetVariables,
} from "@/features/deploy";
import { deployApi, readJsonBody, scopeOperator } from "@/lib/deploy-api";
import { parseOrThrow, targetRefSchema } from "@/lib/deploy-target-ref";

export const runtime = "nodejs";

const updateSchema = targetRefSchema.extend({
  values: z.record(
    z.string(),
    z.union([z.string(), z.number(), z.boolean(), z.null()])
  ),
});

export function GET(request: Request) {
  return deployApi(request, async (scope) => {
    const ref = parseOrThrow(
      targetRefSchema,
      Object.fromEntries(new URL(request.url).searchParams)
    );
    assertScope(scope, ref.appId, ref.environmentId);
    return { variables: await listTargetVariables(ref) };
  });
}

/** 保存变量覆盖，下次部署时生效 */
export function PUT(request: Request) {
  return deployApi(request, async (scope) => {
    const { values, ...ref } = parseOrThrow(
      updateSchema,
      await readJsonBody(request)
    );
    assertScope(scope, ref.appId, ref.environmentId);
    return {
      variables: await setTargetVariables(ref, values, scopeOperator(scope)),
    };
  });
}
