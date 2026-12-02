import { nameSchema } from "@repo/services/deploy";
import z from "zod";

import { assertScope, issueAppToken, revokeAppToken } from "@/features/deploy";
import { deployApi, readJsonBody, scopeOperator } from "@/lib/deploy-api";
import { parseOrThrow } from "@/lib/deploy-target-ref";

export const runtime = "nodejs";

type Context = { params: Promise<{ appId: string }> };

const issueSchema = z.object({ clusters: z.array(nameSchema).min(1) });

/**
 * 给应用签发部署 token：只能发布这一个应用，并部署到 clusters 里列出的集群。
 * 重新签发后旧的失效。只有全局 token 可以
 */
export function POST(request: Request, { params }: Context) {
  return deployApi(request, async (scope) => {
    assertScope(scope);
    const { clusters } = parseOrThrow(issueSchema, await readJsonBody(request));
    return {
      token: await issueAppToken(
        (await params).appId,
        clusters,
        scopeOperator(scope)
      ),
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
