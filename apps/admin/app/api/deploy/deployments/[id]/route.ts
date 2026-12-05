import { assertScope, getDeployment } from "@/features/deploy";
import { deployApi } from "@/lib/deploy-api";

export const runtime = "nodejs";

export function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return deployApi(request, async (scope) => {
    const deployment = await getDeployment((await params).id);
    assertScope(scope, deployment.appId);
    return { deployment };
  });
}
