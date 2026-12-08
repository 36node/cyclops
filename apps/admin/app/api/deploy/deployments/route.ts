import { nameSchema } from "@repo/services/deploy";
import z from "zod";

import {
  assertScope,
  createDeployment,
  DeployForbiddenError,
  isUiAppKey,
  listDeployments,
} from "@/features/deploy";
import { deployApi, readJsonBody, scopeOperator } from "@/lib/deploy-api";
import { parseOrThrow } from "@/lib/deploy-target-ref";

export const runtime = "nodejs";

const createSchema = z.object({
  appId: nameSchema,
  version: z.string().min(1).optional(),
  environmentId: nameSchema,
  profile: nameSchema,
  action: z.enum(["deploy", "uninstall"]).default("deploy"),
});

export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  return deployApi(request, async (scope) => ({
    deployments: await listDeployments({
      appId:
        scope.kind === "app" ? scope.appId : (params.get("appId") ?? undefined),
      environmentId: params.get("environmentId") ?? undefined,
    }),
  }));
}

export function POST(request: Request) {
  return deployApi(
    request,
    async (scope) => {
      const input = parseOrThrow(createSchema, await readJsonBody(request));
      assertScope(scope, input.appId, input.environmentId);
      if (await isUiAppKey(input.appId)) {
        throw new DeployForbiddenError(
          "在 cyclops 里创建的应用不能用这个接口部署，用 /api/deploy/apps/apply"
        );
      }
      return {
        deployment: await createDeployment({
          ...input,
          operator: scopeOperator(scope),
        }),
      };
    },
    201
  );
}
