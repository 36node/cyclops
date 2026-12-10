import "server-only";

import {
  AgentOutdatedError,
  AgentRequestError,
  AgentTimeoutError,
  AppInvalidError,
  AppNotFoundError,
  AppRepositoryMismatchError,
  AppTokenInvalidError,
  BrokerUnavailableError,
  DeployForbiddenError,
  DeploymentInProgressError,
  DeploymentNotFoundError,
  type DeployScope,
  EnvironmentExistsError,
  EnvironmentNotFoundError,
  EnvironmentOfflineError,
  EnvironmentTypeMismatchError,
  ensureDeployListener,
  NamespaceForbiddenError,
  ProfileNotFoundError,
  ReleaseInvalidError,
  ReleaseNotFoundError,
  resolveDeployScope,
  SecretInvalidError,
  TargetNotDeployedError,
  TargetOwnedError,
  UserTokenInvalidError,
  VariableInvalidError,
} from "@repo/services/deploy";
import { NextResponse } from "next/server";

import { env } from "@/env";

type CodedError = Error & { code: string };

const STATUS_BY_ERROR: [new () => CodedError, number][] = [
  [ReleaseInvalidError, 400],
  [AppTokenInvalidError, 400],
  [SecretInvalidError, 400],
  [EnvironmentTypeMismatchError, 400],
  [ProfileNotFoundError, 400],
  [AppInvalidError, 400],
  [UserTokenInvalidError, 400],
  [DeployForbiddenError, 403],
  [NamespaceForbiddenError, 403],
  [AppNotFoundError, 404],
  [AppRepositoryMismatchError, 409],
  [EnvironmentNotFoundError, 404],
  [ReleaseNotFoundError, 404],
  [DeploymentNotFoundError, 404],
  [DeploymentInProgressError, 409],
  [EnvironmentExistsError, 409],
  [EnvironmentOfflineError, 409],
  [VariableInvalidError, 400],
  [TargetNotDeployedError, 409],
  [TargetOwnedError, 409],
  [AgentOutdatedError, 409],
  [AgentRequestError, 502],
  [BrokerUnavailableError, 503],
  [AgentTimeoutError, 504],
];

function mapDeployError(error: unknown): NextResponse {
  for (const [ErrorClass, status] of STATUS_BY_ERROR) {
    if (error instanceof ErrorClass) {
      return NextResponse.json(
        { code: error.code, error: error.message },
        { status }
      );
    }
  }

  console.error("Deploy API failed:", error);
  return NextResponse.json(
    { code: "INTERNAL_SERVER_ERROR", error: "服务器错误" },
    { status: 500 }
  );
}

const BEARER_PATTERN = /^Bearer\s+(.+)$/i;

function unauthorized(): Response {
  return NextResponse.json(
    { code: "UNAUTHORIZED", error: "Unauthorized" },
    { status: 401 }
  );
}

/** 给审计用的操作人标识 */
export function scopeOperator(scope: DeployScope): string {
  if (scope.kind === "app") {
    return `token:${scope.appId}`;
  }
  if (scope.kind === "user") {
    return `${scope.actor.viewer.username}（${scope.actor.tokenName}）`;
  }
  return "api";
}

function forbidden(): Response {
  return NextResponse.json(
    {
      code: "DEPLOY_FORBIDDEN",
      error:
        "个人令牌不能调这个接口：它只能按「集群 + 命名空间 + 名称」部署应用（cyclops apply）和管理 Secret（cyclops secret，不带 --profile）",
    },
    { status: 403 }
  );
}

/**
 * 部署 API（给 CLI / CI 用）的公共包装：解析 token 的权限范围、确保 agent 监听已启动、
 * 把业务错误转成 HTTP 状态码。handler 里用 assertScope 检查应用 token 能不能做这件事。
 */
export async function deployApi(
  request: Request,
  handler: (scope: DeployScope) => Promise<unknown>,
  successStatus = 200,
  /** 个人令牌能不能调这个接口。默认不能：旧接口是给 .cyclops/ 和全局 token 用的 */
  options: { allowUserToken?: boolean } = {}
): Promise<Response> {
  const token =
    request.headers.get("authorization")?.match(BEARER_PATTERN)?.[1]?.trim() ??
    null;

  try {
    const scope = await resolveDeployScope(token, env.CI_RUNNER_API_TOKEN);
    if (!scope) {
      return unauthorized();
    }
    if (scope.kind === "user" && !options.allowUserToken) {
      return forbidden();
    }
    await ensureDeployListener();
    return NextResponse.json(await handler(scope), { status: successStatus });
  } catch (error) {
    return mapDeployError(error);
  }
}

export async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return;
  }
}
