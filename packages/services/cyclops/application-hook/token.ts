import { randomBytes } from "node:crypto";

import { ApplicationNotFoundError } from "../application";
import { getApplicationConfig } from "../application/config";
import { db } from "../db";
import { decryptSecret, encryptSecret, timingSafeEqualStrings } from "./crypto";
import type { ApplicationHookSummary } from "./types";

const TOKEN_PREFIX = "wht-";
const SECRET_BYTES = 32;
const SECRET_HEX_LENGTH = SECRET_BYTES * 2;
const SECRET_HEX_RE = /^[0-9a-f]{64}$/i;

export function buildToken(applicationId: string, secret: string): string {
  return `${TOKEN_PREFIX}${applicationId}-${secret}`;
}

export function parseHookToken(
  hookToken: string
): { applicationId: string; secret: string } | null {
  if (!hookToken.startsWith(TOKEN_PREFIX)) {
    return null;
  }

  const rest = hookToken.slice(TOKEN_PREFIX.length);
  const separatorIndex = rest.length - SECRET_HEX_LENGTH - 1;
  if (separatorIndex <= 0 || rest[separatorIndex] !== "-") {
    return null;
  }

  const applicationId = rest.slice(0, separatorIndex);
  const secret = rest.slice(separatorIndex + 1);
  if (!(applicationId && SECRET_HEX_RE.test(secret))) {
    return null;
  }

  return { applicationId, secret };
}

async function createHookRow(
  applicationId: string
): Promise<ApplicationHookSummary> {
  const secret = randomBytes(SECRET_BYTES).toString("hex");
  const encrypted = encryptSecret(applicationId, secret);
  await db.applicationHook.upsert({
    create: { applicationId, ...encrypted },
    update: encrypted,
    where: { applicationId },
  });

  return { applicationId, token: buildToken(applicationId, secret) };
}

export async function getApplicationHookByApplicationId(
  applicationId: string
): Promise<ApplicationHookSummary | null> {
  const row = await db.applicationHook.findUnique({ where: { applicationId } });
  if (!row) {
    return null;
  }

  const secret = decryptSecret(applicationId, row);
  if (!secret) {
    throw new Error(
      `Failed to decrypt webhook secret for application ${applicationId}`
    );
  }

  return { applicationId, token: buildToken(applicationId, secret) };
}

export async function getOrCreateApplicationHook(
  applicationId: string
): Promise<ApplicationHookSummary> {
  const application = await getApplicationConfig(applicationId);
  if (!application) {
    throw new ApplicationNotFoundError();
  }

  const row = await db.applicationHook.findUnique({ where: { applicationId } });
  if (!row) {
    return createHookRow(applicationId);
  }

  const secret = decryptSecret(applicationId, row);
  if (!secret) {
    throw new Error(
      `Failed to decrypt webhook secret for application ${applicationId}`
    );
  }

  return { applicationId, token: buildToken(applicationId, secret) };
}

export async function regenerateApplicationHook(
  applicationId: string
): Promise<ApplicationHookSummary> {
  const application = await getApplicationConfig(applicationId);
  if (!application) {
    throw new ApplicationNotFoundError();
  }

  return createHookRow(applicationId);
}

export async function findApplicationIdByHookToken(
  hookToken: string
): Promise<string | null> {
  const parsed = parseHookToken(hookToken);
  if (!parsed) {
    return null;
  }

  const row = await db.applicationHook.findUnique({
    where: { applicationId: parsed.applicationId },
  });
  if (!row) {
    return null;
  }

  const secret = decryptSecret(parsed.applicationId, row);
  if (!secret) {
    return null;
  }

  return timingSafeEqualStrings(secret, parsed.secret)
    ? parsed.applicationId
    : null;
}
