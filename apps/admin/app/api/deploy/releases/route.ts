import { assertScope, createRelease, listReleases } from "@/features/deploy";
import { deployApi, readJsonBody } from "@/lib/deploy-api";

export const runtime = "nodejs";

export function GET(request: Request) {
  const requested = new URL(request.url).searchParams.get("appId") ?? undefined;
  return deployApi(request, async (scope) => ({
    releases: await listReleases(
      scope.kind === "app" ? scope.appId : requested
    ),
  }));
}

/** 登记应用的一个版本，内容由 CLI 从应用仓库的 .cyclops/ 读出 */
export function POST(request: Request) {
  return deployApi(
    request,
    async (scope) => {
      const body = await readJsonBody(request);
      const appId = (body as { manifest?: { id?: unknown } } | undefined)
        ?.manifest?.id;
      assertScope(scope, typeof appId === "string" ? appId : undefined);
      return { release: await createRelease(body) };
    },
    201
  );
}
