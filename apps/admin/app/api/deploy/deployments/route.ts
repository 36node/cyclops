import { nameSchema } from "@repo/services/deploy";
import z from "zod";

import {
  createDeployment,
  listDeployments,
  ReleaseInvalidError,
} from "@/features/deploy";
import { deployApi, readJsonBody } from "@/lib/deploy-api";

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
      const input = createSchema.safeParse(await readJsonBody(request));
      if (!input.success) {
        const issue = input.error.issues[0];
        throw new ReleaseInvalidError(
          `请求不合法: ${issue?.path.join(".") ?? ""} ${issue?.message ?? ""}`
        );
      }
      return {
        deployment: await createDeployment({ ...input.data, operator: "api" }),
      };
    },
    201
  );
}
