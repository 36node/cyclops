import {
  ApplicationDeployInProgressError,
  ApplicationHookNotFoundError,
  ApplicationNotFoundError,
  ApplicationNotInstalledError,
  ApplicationVariableEmptyError,
  ApplicationVariableNotOverridableError,
  ApplicationVariableUnknownError,
  type TriggerApplicationHookActionInput,
  triggerApplicationHookAction,
} from "@repo/services/cyclops";
import { NextResponse } from "next/server";

import { resolveWebhookBaseUrl } from "@/lib/webhook-url";

export async function triggerHookAndRespond(
  input: TriggerApplicationHookActionInput
): Promise<NextResponse> {
  let baseUrl: string;
  try {
    baseUrl = await resolveWebhookBaseUrl();
  } catch (error) {
    console.error("Resolve webhook base URL failed (preflight):", error);
    return NextResponse.json(
      {
        code: "WEBHOOK_BASE_URL_NOT_CONFIGURED",
        error: `WEBHOOK_PUBLIC_BASE_URL is not configured; refuse to create ${input.action} task`,
      },
      { status: 500 }
    );
  }

  try {
    const { task, paths } = await triggerApplicationHookAction(input);
    return NextResponse.json(
      {
        getLogsUrl: `${baseUrl}${paths.getLogsPath}`,
        getStatusUrl: `${baseUrl}${paths.getStatusPath}`,
        task: { id: task.id, status: task.status },
      },
      { status: 202 }
    );
  } catch (error) {
    return mapTriggerError(error, input.action);
  }
}

function mapTriggerError(error: unknown, action: string): NextResponse {
  if (
    error instanceof ApplicationHookNotFoundError ||
    error instanceof ApplicationNotFoundError
  ) {
    return NextResponse.json(
      { code: "NOT_FOUND", error: "Not Found" },
      { status: 404 }
    );
  }

  if (
    error instanceof ApplicationVariableUnknownError ||
    error instanceof ApplicationVariableNotOverridableError ||
    error instanceof ApplicationVariableEmptyError
  ) {
    return NextResponse.json(
      { code: error.code, error: error.message },
      { status: 400 }
    );
  }

  if (
    error instanceof ApplicationDeployInProgressError ||
    error instanceof ApplicationNotInstalledError
  ) {
    return NextResponse.json(
      { code: error.code, error: error.message },
      { status: 409 }
    );
  }

  console.error(`Trigger application hook ${action} failed:`, error);
  return NextResponse.json(
    { code: "INTERNAL_SERVER_ERROR", error: "服务器错误" },
    { status: 500 }
  );
}
