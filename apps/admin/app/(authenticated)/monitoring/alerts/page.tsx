import type { AlertRuleStatus } from "@repo/services/prometheus";
import { listAlertRules } from "@repo/services/prometheus";
import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { AlertsDataTable } from "./components/data-table";

export const metadata: Metadata = {
  title: "运维管理系统 - 监控 - 警报",
  description: "运维管理系统监控警报页面",
};

type MonitoringAlertsPageProps = {
  searchParams?: Promise<{
    status?: string | string[];
  }>;
};

const validStatuses = new Set<AlertRuleStatus>([
  "ALERTING",
  "PENDING",
  "NORMAL",
]);

function normalizeStatus(value: string | string[] | undefined) {
  const values = Array.isArray(value) ? value : [];
  if (typeof value === "string") {
    values.push(value);
  }
  return values.filter((status): status is AlertRuleStatus =>
    validStatuses.has(status as AlertRuleStatus)
  );
}

export default async function MonitoringAlertsPage({
  searchParams,
}: MonitoringAlertsPageProps) {
  const params = await searchParams;
  const alerts = await listAlertRules();
  const defaultStatus = normalizeStatus(params?.status);

  return (
    <>
      <PageHeader title="警报规则" />
      <AlertsDataTable
        data={alerts}
        defaultStatus={defaultStatus}
        key={defaultStatus.join(",") || "all"}
      />
    </>
  );
}
