import z from "zod";

import {
  DeployForbiddenError,
  type DeployScope,
  deleteSecretsWithToken,
  getSecretsWithToken,
  setSecretsWithToken,
  type TokenActor,
} from "@/features/deploy";
import { deployApi, readJsonBody } from "@/lib/deploy-api";
import { parseOrThrow } from "@/lib/deploy-target-ref";

export const runtime = "nodejs";

/**
 * 用个人令牌管理 Secret（`cyclops secret`），按「集群 + 命名空间 + 名称」定位，和 /api/deploy/apps/apply 一致。
 * 带 app 是应用的 Secret，不带是命名空间的共享 Secrets。定位字段和权限由 services 校验。
 * 应用 token（.cyclops/ 发布的应用）用 /api/deploy/targets/secrets。
 */

const locatorSchema = z.object({
  cluster: z.string(),
  namespace: z.string().optional(),
  app: z.string().optional(),
});
// items 的内容（变量名、密文格式）由 services 校验
const setSchema = locatorSchema.extend({ items: z.array(z.unknown()) });
const deleteSchema = locatorSchema.extend({
  names: z.array(z.string()).optional(),
  all: z.boolean().optional(),
});

function requireActor(scope: DeployScope): TokenActor {
  if (scope.kind !== "user") {
    throw new DeployForbiddenError(
      "这个接口只认个人令牌（在 cyclops 的「访问令牌」里签发）"
    );
  }
  return scope.actor;
}

/** 有哪些变量、是否已设置，以及加密要用的集群公钥和上下文。不返回任何值 */
export function GET(request: Request) {
  return deployApi(
    request,
    async (scope) => {
      const locator = parseOrThrow(
        locatorSchema,
        Object.fromEntries(new URL(request.url).searchParams)
      );
      return {
        secrets: await getSecretsWithToken(requireActor(scope), locator),
      };
    },
    200,
    { allowUserToken: true }
  );
}

/**
 * 设置 Secret。items 里的值必须已经用 GET 返回的公钥和上下文加密（@repo/agent-protocol 的 sealSecret）：
 * cyclops 只把密文转给目标集群的 agent，不保存。
 */
export function PUT(request: Request) {
  return deployApi(
    request,
    async (scope) => {
      const { items, ...locator } = parseOrThrow(
        setSchema,
        await readJsonBody(request)
      );
      return {
        secrets: await setSecretsWithToken(requireActor(scope), locator, items),
      };
    },
    200,
    { allowUserToken: true }
  );
}

/** 删除变量（names），或清除应用的整个 Secret（all: true） */
export function DELETE(request: Request) {
  return deployApi(
    request,
    async (scope) => {
      const { names, all, ...locator } = parseOrThrow(
        deleteSchema,
        await readJsonBody(request)
      );
      return {
        secrets: await deleteSecretsWithToken(
          requireActor(scope),
          locator,
          names ?? [],
          all
        ),
      };
    },
    200,
    { allowUserToken: true }
  );
}
