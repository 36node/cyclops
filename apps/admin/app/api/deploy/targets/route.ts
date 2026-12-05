import { listDeploymentTargets } from "@/features/deploy";
import { deployApi } from "@/lib/deploy-api";

export const runtime = "nodejs";

/** 每个「应用 × 集群 × profile」的最近一次操作和 agent 上报的当前状态 */
export function GET(request: Request) {
  const environmentId =
    new URL(request.url).searchParams.get("environmentId") ?? undefined;
  return deployApi(request, async (scope) => ({
    targets: await listDeploymentTargets({
      environmentId,
      appId: scope.kind === "app" ? scope.appId : undefined,
    }),
  }));
}
