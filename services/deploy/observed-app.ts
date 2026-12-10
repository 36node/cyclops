import {
  isReady,
  type Snapshot,
  snapshotSchema,
  targetKey,
} from "@repo/agent-protocol";
import { type App, db } from "@repo/db";

import { isEnvironmentOnline } from "./environment";

export type ObservedState = {
  live: Snapshot | null;
  liveAt: string | null;
  online: boolean;
};

/** External applications have no local deployment history; use actual agent observations only. */
export async function loadObservedStates(
  apps: App[]
): Promise<Map<string, ObservedState>> {
  const observed = apps.filter((app) => app.externallyManaged);
  if (observed.length === 0) {
    return new Map();
  }
  const [environments, states] = await Promise.all([
    db.environment.findMany({
      where: { id: { in: observed.map((app) => app.environmentId) } },
    }),
    db.targetState.findMany({
      where: {
        OR: observed.map((app) => ({
          environmentId: app.environmentId,
          key: targetKey({
            type: "helm",
            namespace: app.namespace,
            release: app.release,
          }),
        })),
      },
    }),
  ]);
  return new Map(
    observed.map((app) => {
      const environment = environments.find(
        (entry) => entry.id === app.environmentId
      );
      const online = Boolean(environment && isEnvironmentOnline(environment));
      const key = targetKey({
        type: "helm",
        namespace: app.namespace,
        release: app.release,
      });
      const state = states.find(
        (entry) =>
          entry.environmentId === app.environmentId && entry.key === key
      );
      const parsed = snapshotSchema.safeParse(state?.snapshot);
      const usable =
        online &&
        state &&
        Date.now() - state.reportedAt.getTime() < 120_000 &&
        parsed.success;
      return [
        app.key,
        {
          online,
          live: usable ? parsed.data : null,
          liveAt: usable ? state.reportedAt.toISOString() : null,
        },
      ];
    })
  );
}

export function observedStatus(live: Snapshot | null, online: boolean) {
  if (!live) {
    return {
      status: "unknown" as const,
      note: online
        ? "等待 agent 查询外部应用的实际状态"
        : "集群 agent 离线，暂时无法获取应用状态",
    };
  }
  if (!live.installed) {
    return {
      status: "uninstalled" as const,
      note: "agent 已确认集群中未安装此应用",
    };
  }
  return {
    status: isReady(live) ? ("running" as const) : ("not-ready" as const),
    note: "由外部控制端管理，本平台仅展示实际运行状态",
  };
}
