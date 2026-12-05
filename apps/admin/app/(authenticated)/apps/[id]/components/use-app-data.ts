"use client";

import type { AppDetail } from "@repo/services/deploy";
import { useEffect, useState } from "react";

import {
  appAlertsAction,
  appMetricsAction,
  chartVersionsAction,
} from "@/features/apps/action";

type AlertsResult = Awaited<ReturnType<typeof appAlertsAction>>;
export type AppAlert = Extract<AlertsResult, { success: true }>["data"][number];

export type AppAlertsState = {
  /** null：还在读 */
  alerts: AppAlert[] | null;
  error: string | null;
};

const ALERTS_REFRESH_MS = 30_000;
const RESTARTS_REFRESH_MS = 5 * 60_000;

/**
 * chart 的版本列表，新的在前。要经集群的 agent 去问仓库，慢而且可能读不到：
 * 页面先出来，列表在浏览器里再取。null 表示还在读，空数组表示没读到。
 */
export function useChartVersions(app: AppDetail): string[] | null {
  const [versions, setVersions] = useState<string[] | null>(null);
  const { environmentId, namespace, chartRef } = app;
  useEffect(() => {
    let stale = false;
    setVersions(null);
    chartVersionsAction({ environmentId, namespace, chartRef }).then(
      (result) => {
        if (!stale) {
          setVersions(result.success ? result.data : []);
        }
      }
    );
    return () => {
      stale = true;
    };
  }, [environmentId, namespace, chartRef]);
  return versions;
}

/** 和这个应用有关的警报，定时重新取。概览卡片和「警报」页共用一份 */
export function useAppAlerts(appId: string): AppAlertsState {
  const [state, setState] = useState<AppAlertsState>({
    alerts: null,
    error: null,
  });
  useEffect(() => {
    let stopped = false;
    const load = async () => {
      const result = await appAlertsAction(appId);
      if (stopped) {
        return;
      }
      if (result.success) {
        setState({ alerts: result.data, error: null });
      } else {
        setState((current) => ({
          alerts: current.alerts,
          error: result.error.message,
        }));
      }
    };
    load();
    const timer = setInterval(load, ALERTS_REFRESH_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [appId]);
  return state;
}

/** 近 24 小时容器重启的次数。指标查不到、或者这个应用没有指标时是 null，界面上就不写这一句 */
export function useRestarts24h(appId: string): number | null {
  const [restarts, setRestarts] = useState<number | null>(null);
  useEffect(() => {
    let stopped = false;
    const load = async () => {
      const result = await appMetricsAction({ id: appId, range: "24h" });
      if (stopped) {
        return;
      }
      if (
        !result.success ||
        result.data.error ||
        result.data.restarts.length === 0
      ) {
        setRestarts(null);
        return;
      }
      const total = result.data.restarts.reduce(
        (sum, item) =>
          sum + item.points.reduce((inner, point) => inner + point.v, 0),
        0
      );
      setRestarts(Math.round(total));
    };
    load();
    const timer = setInterval(load, RESTARTS_REFRESH_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [appId]);
  return restarts;
}
