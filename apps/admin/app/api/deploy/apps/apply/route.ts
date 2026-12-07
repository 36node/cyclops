import { applyApp, DeployForbiddenError, removeApp } from "@/features/deploy";
import { deployApi, readJsonBody } from "@/lib/deploy-api";

export const runtime = "nodejs";

const TOKEN_REQUIRED =
  "这个接口只认个人令牌（在 cyclops 的「访问令牌」里签发）";

/**
 * 应用仓库的 CI 按「集群 + 命名空间 + 名称」创建或更新应用并部署。只认个人令牌。
 * 设计见 docs/plans/2026-12-07-ci-deploy-ui-apps.md
 */
export function POST(request: Request) {
  return deployApi(
    request,
    async (scope) => {
      if (scope.kind !== "user") {
        throw new DeployForbiddenError(TOKEN_REQUIRED);
      }
      return await applyApp(scope.actor, await readJsonBody(request));
    },
    200,
    { allowUserToken: true }
  );
}

/** 删除应用：还装着就先卸载（返回 uninstalling），卸载完再调一次删除记录 */
export function DELETE(request: Request) {
  return deployApi(
    request,
    async (scope) => {
      if (scope.kind !== "user") {
        throw new DeployForbiddenError(TOKEN_REQUIRED);
      }
      return await removeApp(scope.actor, await readJsonBody(request));
    },
    200,
    { allowUserToken: true }
  );
}
