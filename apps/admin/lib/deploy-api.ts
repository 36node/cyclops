import "server-only";

import {
  AgentRequestError,
  AgentTimeoutError,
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
  ProfileNotFoundError,
  ReleaseInvalidError,
  ReleaseNotFoundError,
  resolveDeployScope,
  SecretInvalidError,
  TargetNotDeployedError,
  TargetOwnedError,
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
  [DeployForbiddenError, 403],
  [EnvironmentNotFoundError, 404],
  [ReleaseNotFoundError, 404],
  [DeploymentNotFoundError, 404],
  [DeploymentInProgressError, 409],
  [EnvironmentExistsError, 409],
  [EnvironmentOfflineError, 409],
  [VariableInvalidError, 400],
  [TargetNotDeployedError, 409],
  [TargetOwnedError, 409],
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
export const scopeOperator = (scope: DeployScope) =>
  scope.kind === "app" ? `token:${scope.appId}` : "api";

/**
 * 部署 API（给 CLI / CI 用）的公共包装：解析 token 的权限范围、确保 agent 监听已启动、
 * 把业务错误转成 HTTP 状态码。handler 里用 assertScope 检查应用 token 能不能做这件事。
 */
export async function deployApi(
  request: Request,
  handler: (scope: DeployScope) => Promise<unknown>,
  successStatus = 200
): Promise<Response> {
  const token =
    request.headers.get("authorization")?.match(BEARER_PATTERN)?.[1]?.trim() ??
    null;

  try {
    const scope = await resolveDeployScope(token, env.CI_RUNNER_API_TOKEN);
    if (!scope) {
      return unauthorized();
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
