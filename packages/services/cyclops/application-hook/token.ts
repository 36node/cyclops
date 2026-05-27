import { randomBytes } from "node:crypto";

import { ApplicationNotFoundError } from "../application";
import { getApplicationConfig } from "../application/config";
import { db } from "../db";
import type { ApplicationHookSummary } from "./types";

const SECRET_BYTES = 32;

function generateToken(site: string): string {
  return `wht-${site}-${randomBytes(SECRET_BYTES).toString("hex")}`;
}

export async function getApplicationHookBySite(
  site: string
): Promise<ApplicationHookSummary | null> {
  const row = await db.applicationHook.findUnique({ where: { site } });
  return row ? { site: row.site, token: row.token } : null;
}

export async function getOrCreateApplicationHook(
  site: string
): Promise<ApplicationHookSummary> {
  const application = await getApplicationConfig(site);
  if (!application) {
    throw new ApplicationNotFoundError();
  }

  const row = await db.applicationHook.upsert({
    where: { site },
    create: { site, token: generateToken(site) },
    update: {},
  });
  return { site: row.site, token: row.token };
}

export async function regenerateApplicationHook(
  site: string
): Promise<ApplicationHookSummary> {
  const application = await getApplicationConfig(site);
  if (!application) {
    throw new ApplicationNotFoundError();
  }

  const token = generateToken(site);
  const row = await db.applicationHook.upsert({
    create: { site, token },
    update: { token },
    where: { site },
  });

  return { site: row.site, token: row.token };
}

export async function findSiteByHookToken(
  hookToken: string
): Promise<string | null> {
  const row = await db.applicationHook.findUnique({
    select: { site: true },
    where: { token: hookToken },
  });
  return row?.site ?? null;
}
