import { listEnvironments } from "@/features/deploy";
import { deployApi } from "@/lib/deploy-api";

export const runtime = "nodejs";

export function GET(request: Request) {
  return deployApi(request, async () => ({
    environments: await listEnvironments(),
  }));
}
