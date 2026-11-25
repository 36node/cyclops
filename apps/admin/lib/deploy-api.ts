import "server-only";

import {
  AgentRequestError,
  AgentTimeoutError,
  BrokerUnavailableError,
  DeploymentInProgressError,
  DeploymentNotFoundError,
  EnvironmentNotFoundError,
  EnvironmentOfflineError,
  EnvironmentTypeMismatchError,
  ensureDeployListener,
  ProfileNotFoundError,
  ReleaseInvalidError,
  ReleaseNotFoundError,
  TargetNotDeployedError,
  VariableInvalidError,
} from "@repo/services/deploy";
import { NextResponse } from "next/server";

import { requireRunnerToken } from "./require-runner-token";

type CodedError = Error & { code: string };

const STATUS_BY_ERROR: [new () => CodedError, number][] = [
  [ReleaseInvalidError, 400],
  [EnvironmentTypeMismatchError, 400],
  [ProfileNotFoundError, 400],
  [EnvironmentNotFoundError, 404],
  [ReleaseNotFoundError, 404],
  [DeploymentNotFoundError, 404],
  [DeploymentInProgressError, 409],
  [EnvironmentOfflineError, 409],
  [VariableInvalidError, 400],
  [TargetNotDeployedError, 409],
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

/**
 * 部署 API（给 CLI / CI 用）的公共包装：校验 token、确保 agent 监听已启动、
 * 把业务错误转成 HTTP 状态码。
 */
export async function deployApi(
  request: Request,
  handler: () => Promise<unknown>,
  successStatus = 200
): Promise<Response> {
  const gate = requireRunnerToken(request);
  if (!gate.ok) {
    return gate.response;
  }

  try {
    await ensureDeployListener();
    return NextResponse.json(await handler(), { status: successStatus });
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
