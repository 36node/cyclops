import { randomBytes } from "node:crypto";

import { ApplicationNotFoundError } from "../application";
import { getApplicationConfig } from "../application/config";
import { db } from "../db";
import type { ApplicationHookSummary } from "./types";

const SECRET_BYTES = 32;

function generateToken(applicationId: string): string {
  return `wht-${applicationId}-${randomBytes(SECRET_BYTES).toString("hex")}`;
}

export async function getApplicationHookByApplicationId(
  applicationId: string
): Promise<ApplicationHookSummary | null> {
  const row = await db.applicationHook.findUnique({ where: { applicationId } });
  return row ? { applicationId: row.applicationId, token: row.token } : null;
}

export async function getOrCreateApplicationHook(
  applicationId: string
): Promise<ApplicationHookSummary> {
  const application = await getApplicationConfig(applicationId);
  if (!application) {
    throw new ApplicationNotFoundError();
  }

  const row = await db.applicationHook.upsert({
    where: { applicationId },
    create: { applicationId, token: generateToken(applicationId) },
    update: {},
  });
  return { applicationId: row.applicationId, token: row.token };
}

export async function regenerateApplicationHook(
  applicationId: string
): Promise<ApplicationHookSummary> {
  const application = await getApplicationConfig(applicationId);
  if (!application) {
    throw new ApplicationNotFoundError();
  }

  const token = generateToken(applicationId);
  const row = await db.applicationHook.upsert({
    create: { applicationId, token },
    update: { token },
    where: { applicationId },
  });

  return { applicationId: row.applicationId, token: row.token };
}

export async function findApplicationIdByHookToken(
  hookToken: string
): Promise<string | null> {
  const row = await db.applicationHook.findUnique({
    select: { applicationId: true },
    where: { token: hookToken },
  });
  return row?.applicationId ?? null;
}
