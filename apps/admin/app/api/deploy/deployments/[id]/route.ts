import {
  assertScope,
  assertTokenCanSeeApp,
  getDeployment,
} from "@/features/deploy";
import { deployApi } from "@/lib/deploy-api";

export const runtime = "nodejs";

export function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return deployApi(
    request,
    async (scope) => {
      const deployment = await getDeployment((await params).id);
      if (scope.kind === "user") {
        await assertTokenCanSeeApp(scope.actor, deployment.appId);
      } else {
        assertScope(scope, deployment.appId);
      }
      return { deployment };
    },
    200,
    { allowUserToken: true }
  );
}
