import { listAlertInstances } from "@repo/services/cyclops";
import { cache } from "react";

// 每次渲染只读一次全部实例。监控不可用时仍可操作侧栏，null 与没有告警的空数组分开。
export const loadSidebarAlerts = cache(async () => {
  try {
    return await listAlertInstances(undefined, AbortSignal.timeout(1500));
  } catch {
    return null;
  }
});
