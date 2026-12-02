import { type ClusterScope, listAlertRules } from "@repo/prometheus";

import type { AlertSummary } from "./types";

export async function getAlertSummary(
  cluster?: ClusterScope
): Promise<AlertSummary> {
  const alerts = await listAlertRules(cluster);
  return alerts.reduce<AlertSummary>(
    (summary, alert) => {
      if (alert.status === "ALERTING") {
        summary.alerting += 1;
      } else if (alert.status === "PENDING") {
        summary.pending += 1;
      } else {
        summary.normal += 1;
      }
      return summary;
    },
    { alerting: 0, normal: 0, pending: 0 }
  );
}
