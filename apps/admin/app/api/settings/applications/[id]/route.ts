import { ApplicationIdImmutableError } from "@repo/services/cyclops";
import { NextResponse } from "next/server";

import {
  type ApplicationConfig,
  createApplication,
  deleteApplication,
  getApplicationConfig,
  updateApplication,
} from "@/features/application";
import { mapApplicationConfigError } from "@/lib/application-config-api-error";
import { requireRunnerToken } from "@/lib/require-runner-token";
import { revalidateApplicationSettings } from "@/lib/revalidate-application-settings";
import { RUNNER_OPERATOR } from "@/lib/runner-operator";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

function normalizeApplicationInput(
  rawBody: unknown,
  pathId: string
): ApplicationConfig {
  const body =
    typeof rawBody === "object" && rawBody !== null
      ? (rawBody as Record<string, unknown>)
      : {};
  if (body.id !== undefined && body.id !== pathId) {
    throw new ApplicationIdImmutableError();
  }
  return { ...body, id: pathId } as ApplicationConfig;
}

export async function PUT(request: Request, { params }: Params) {
  const gate = requireRunnerToken(request);
  if (!gate.ok) {
    return gate.response;
  }
  const { id } = await params;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { code: "INVALID_REQUEST_BODY", error: "请求体不是合法 JSON" },
      { status: 400 }
    );
  }

  try {
    const input = normalizeApplicationInput(rawBody, id);
    const existing = await getApplicationConfig(id);
    const application = existing
      ? await updateApplication(id, input, RUNNER_OPERATOR)
      : await createApplication(input, RUNNER_OPERATOR);
    revalidateApplicationSettings();
    return NextResponse.json(application, { status: existing ? 200 : 201 });
  } catch (error) {
    return mapApplicationConfigError(error);
  }
}

export async function DELETE(request: Request, { params }: Params) {
  const gate = requireRunnerToken(request);
  if (!gate.ok) {
    return gate.response;
  }
  const { id } = await params;

  try {
    await deleteApplication(id, RUNNER_OPERATOR);
    revalidateApplicationSettings();
    return new Response(null, { status: 204 });
  } catch (error) {
    return mapApplicationConfigError(error);
  }
}
