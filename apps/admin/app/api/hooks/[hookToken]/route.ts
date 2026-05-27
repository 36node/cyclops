import {
  ApplicationDeployInProgressError,
  ApplicationHookNotFoundError,
  ApplicationNotFoundError,
  ApplicationNotInstalledError,
  ApplicationVariableEmptyError,
  ApplicationVariableNotOverridableError,
  ApplicationVariableUnknownError,
  triggerApplicationHookDeploy,
} from "@repo/services/cyclops";
import { NextResponse } from "next/server";
import { z } from "zod";

import { resolveWebhookBaseUrl } from "@/lib/webhook-url";

type Params = { params: Promise<{ hookToken: string }> };

const bodySchema = z
  .object({
    overrides: z.record(z.string(), z.string()).optional(),
  })
  .strict();

export async function POST(request: Request, { params }: Params) {
  const { hookToken } = await params;

  let parsedBody: z.infer<typeof bodySchema>;
  try {
    const raw = (await request.text()).trim();
    parsedBody = bodySchema.parse(raw ? JSON.parse(raw) : {});
  } catch (error) {
    return NextResponse.json(
      {
        code: "INVALID_REQUEST_BODY",
        error:
          error instanceof z.ZodError
            ? error.issues.map((issue) => issue.message).join("; ")
            : "请求体不是合法 JSON 或不符合 schema",
      },
      { status: 400 }
    );
  }

  let baseUrl: string;
  try {
    baseUrl = await resolveWebhookBaseUrl();
  } catch (error) {
    console.error("Resolve webhook base URL failed (preflight):", error);
    return NextResponse.json(
      {
        code: "WEBHOOK_BASE_URL_NOT_CONFIGURED",
        error:
          "WEBHOOK_PUBLIC_BASE_URL is not configured; refuse to create deploy task",
      },
      { status: 500 }
    );
  }

  try {
    const { task, paths } = await triggerApplicationHookDeploy({
      hookToken,
      overrides: parsedBody.overrides,
    });
    return NextResponse.json(
      {
        getLogsUrl: `${baseUrl}${paths.getLogsPath}`,
        getStatusUrl: `${baseUrl}${paths.getStatusPath}`,
        task: { id: task.id, status: task.status },
      },
      { status: 202 }
    );
  } catch (error) {
    return mapTriggerError(error);
  }
}

function mapTriggerError(error: unknown): NextResponse {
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

  console.error("Trigger application hook deploy failed:", error);
  return NextResponse.json(
    { code: "INTERNAL_SERVER_ERROR", error: "服务器错误" },
    { status: 500 }
  );
}
