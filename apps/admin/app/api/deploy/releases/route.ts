import { createRelease, listReleases } from "@/features/deploy";
import { deployApi, readJsonBody } from "@/lib/deploy-api";

export const runtime = "nodejs";

export function GET(request: Request) {
  const appId = new URL(request.url).searchParams.get("appId") ?? undefined;
  return deployApi(request, async () => ({
    releases: await listReleases(appId),
  }));
}

/** 登记应用的一个版本，内容由 CLI 从应用仓库的 .cyclops/ 读出 */
export function POST(request: Request) {
  return deployApi(
    request,
    async () => ({ release: await createRelease(await readJsonBody(request)) }),
    201
  );
}
