import { ApplicationNotFoundError } from "@repo/services/cyclops";
import { NextResponse } from "next/server";

import {
  type ApplicationHookSummary,
  buildHookActionPath,
  getOrCreateApplicationHook,
} from "@/features/application";
import { requireRunnerToken } from "@/lib/require-runner-token";
import { resolveAbsoluteWebhookUrl } from "@/lib/webhook-url";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const gate = requireRunnerToken(request);
  if (!gate.ok) {
    return gate.response;
  }
  const { id } = await params;

  let hook: ApplicationHookSummary;
  try {
    hook = await getOrCreateApplicationHook(id);
  } catch (error) {
    if (error instanceof ApplicationNotFoundError) {
      return NextResponse.json(
        { code: error.code, error: error.message },
        { status: 404 }
      );
    }
    console.error("Get-or-create application hook (runner api) failed:", error);
    return NextResponse.json(
      { code: "INTERNAL_SERVER_ERROR", error: "服务器错误" },
      { status: 500 }
    );
  }

  try {
    const [deployWebhookUrl, uninstallWebhookUrl] = await Promise.all([
      resolveAbsoluteWebhookUrl(buildHookActionPath(hook.token, "deploy")),
      resolveAbsoluteWebhookUrl(buildHookActionPath(hook.token, "uninstall")),
    ]);
    return NextResponse.json({
      applicationId: hook.applicationId,
      deployWebhookUrl,
      token: hook.token,
      uninstallWebhookUrl,
    });
  } catch (error) {
    console.error("Resolve webhook base URL failed (runner api):", error);
    return NextResponse.json(
      {
        code: "WEBHOOK_BASE_URL_NOT_CONFIGURED",
        error: "无法解析 webhook base URL",
      },
      { status: 500 }
    );
  }
}
