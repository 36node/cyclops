import { type App, db } from "@repo/db";

import type { TargetRef } from "./types";

/** 当前应用只有一个目标，部署和 Secret 登记沿用 default 标识。 */
export const APP_PROFILE = "default";

export function appTargetRef(
  app: Pick<App, "key" | "environmentId">
): TargetRef {
  return {
    appId: app.key,
    environmentId: app.environmentId,
    profile: APP_PROFILE,
  };
}

/** 旧部署记录不再提供可操作的目标。 */
export async function findTargetApp(ref: TargetRef) {
  if (ref.profile !== APP_PROFILE) {
    return null;
  }
  const app = await db.app.findUnique({
    where: { key: ref.appId },
    select: { environmentId: true, namespace: true, release: true },
  });
  return app?.environmentId === ref.environmentId ? app : null;
}
