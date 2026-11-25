import { assertScope, issueAppToken, revokeAppToken } from "@/features/deploy";
import { deployApi, scopeOperator } from "@/lib/deploy-api";

export const runtime = "nodejs";

type Context = { params: Promise<{ appId: string }> };

/** 给应用签发部署 token（只能发布、部署这一个应用）。重新签发后旧的失效。只有全局 token 可以 */
export function POST(request: Request, { params }: Context) {
  return deployApi(request, async (scope) => {
    assertScope(scope);
    return {
      token: await issueAppToken((await params).appId, scopeOperator(scope)),
    };
  });
}

export function DELETE(request: Request, { params }: Context) {
  return deployApi(request, async (scope) => {
    assertScope(scope);
    await revokeAppToken((await params).appId, scopeOperator(scope));
    return { ok: true };
  });
}
