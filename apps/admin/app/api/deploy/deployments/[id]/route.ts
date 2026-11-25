import { getDeployment } from "@/features/deploy";
import { deployApi } from "@/lib/deploy-api";

export const runtime = "nodejs";

export function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return deployApi(request, async () => ({
    deployment: await getDeployment((await params).id),
  }));
}
