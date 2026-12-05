import {
  assertScope,
  revokeEnvironment,
  rotateEnvironmentCredential,
} from "@/features/deploy";
import { deployApi, scopeOperator } from "@/lib/deploy-api";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

/** 重新签发 agent 凭证，旧凭证失效 */
export function POST(request: Request, { params }: Context) {
  return deployApi(request, async (scope) => {
    assertScope(scope);
    return {
      credential: await rotateEnvironmentCredential(
        (await params).id,
        scopeOperator(scope)
      ),
    };
  });
}

/** 吊销 agent 凭证 */
export function DELETE(request: Request, { params }: Context) {
  return deployApi(request, async (scope) => {
    assertScope(scope);
    await revokeEnvironment((await params).id, scopeOperator(scope));
    return { ok: true };
  });
}
