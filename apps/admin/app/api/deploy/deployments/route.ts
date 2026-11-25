import { nameSchema } from "@repo/services/deploy";
import z from "zod";

import { createDeployment, listDeployments } from "@/features/deploy";
import { deployApi, readJsonBody } from "@/lib/deploy-api";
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
  return deployApi(request, async () => ({
    deployments: await listDeployments({
      appId: params.get("appId") ?? undefined,
      environmentId: params.get("environmentId") ?? undefined,
    }),
  }));
}

export function POST(request: Request) {
  return deployApi(
    request,
    async () => {
      const input = parseOrThrow(createSchema, await readJsonBody(request));
      return {
        deployment: await createDeployment({ ...input, operator: "api" }),
      };
    },
    201
  );
}
