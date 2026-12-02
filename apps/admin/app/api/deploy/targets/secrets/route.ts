import z from "zod";

import {
  assertScope,
  deleteTargetSecrets,
  getTargetSecrets,
  setTargetSecrets,
} from "@/features/deploy";
import { deployApi, readJsonBody, scopeOperator } from "@/lib/deploy-api";
import { parseOrThrow, targetRefSchema } from "@/lib/deploy-target-ref";

export const runtime = "nodejs";

// items 的内容（变量名、密文格式）由 services 校验
const setSchema = targetRefSchema.extend({ items: z.array(z.unknown()) });
const deleteSchema = targetRefSchema.extend({
  names: z.array(z.string()).optional(),
  all: z.boolean().optional(),
});

/**
 * 一个目标的 Secret：有哪些变量、是否已设置，以及加密要用的集群公钥和目标。不返回任何值。
 */
export function GET(request: Request) {
  return deployApi(request, async (scope) => {
    const ref = parseOrThrow(
      targetRefSchema,
      Object.fromEntries(new URL(request.url).searchParams)
    );
    assertScope(scope, ref.appId, ref.environmentId);
    return { secrets: await getTargetSecrets(ref) };
  });
}

/**
 * 设置 Secret。items 里的值必须已经用 GET 返回的公钥加密（见 @repo/agent-protocol 的 sealSecret）：
 * cyclops 只把密文转给目标集群的 agent，不保存。
 */
export function PUT(request: Request) {
  return deployApi(request, async (scope) => {
    const { items, ...ref } = parseOrThrow(
      setSchema,
      await readJsonBody(request)
    );
    assertScope(scope, ref.appId, ref.environmentId);
    return {
      secrets: await setTargetSecrets(ref, items, scopeOperator(scope)),
    };
  });
}

/** 删除变量（names），或清除整个 Secret（all: true） */
export function DELETE(request: Request) {
  return deployApi(request, async (scope) => {
    const { names, all, ...ref } = parseOrThrow(
      deleteSchema,
      await readJsonBody(request)
    );
    assertScope(scope, ref.appId, ref.environmentId);
    return {
      secrets: await deleteTargetSecrets(
        ref,
        all ? "all" : (names ?? []),
        scopeOperator(scope)
      ),
    };
  });
}
