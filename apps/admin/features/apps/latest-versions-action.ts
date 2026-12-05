"use server";

import {
  ensureDeployListener,
  listApps,
  listChartVersions,
} from "@repo/services/deploy";

import { createAction } from "@/lib/action";
import { requireViewer } from "@/lib/viewer";

/**
 * 列表页用：每个应用的 chart 目前最新的版本（应用 id → 版本号）。
 * 同一个集群、命名空间、chart 地址只问一次 agent；读不到的记 null，界面上就不提示升级。
 */
export const latestChartVersionsAction = createAction(async () => {
  const viewer = await requireViewer();
  const apps = await listApps(viewer);
  if (apps.length === 0) {
    return {} as Record<string, string | null>;
  }
  await ensureDeployListener();

  const lookups = new Map<string, Promise<string | null>>();
  const latestOf = (app: (typeof apps)[number]) => {
    const key = JSON.stringify([
      app.environmentId,
      app.namespace,
      app.chartRef,
    ]);
    let lookup = lookups.get(key);
    if (!lookup) {
      lookup = listChartVersions(viewer, {
        environmentId: app.environmentId,
        namespace: app.namespace,
        chartRef: app.chartRef,
      })
        .then((versions) => versions[0] ?? null)
        .catch(() => null);
      lookups.set(key, lookup);
    }
    return lookup;
  };

  const entries = await Promise.all(
    apps.map(async (app) => [app.id, await latestOf(app)] as const)
  );
  return Object.fromEntries(entries) as Record<string, string | null>;
});
