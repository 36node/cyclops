import { listAlertRules } from "@repo/services/prometheus";
import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { AlertsDataTable } from "./components/data-table";

export const metadata: Metadata = {
  title: "运维管理系统 - 报警",
  description: "运维管理系统报警页面",
};

export default async function MonitoringAlertsPage() {
  const alerts = await listAlertRules();

  return (
    <>
      <PageHeader title="报警信息" />
      <AlertsDataTable data={alerts} />
    </>
  );
}
