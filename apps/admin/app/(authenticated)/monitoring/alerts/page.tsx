import type { AlertRuleStatus } from "@repo/services/cyclops";
import { listAlertRules } from "@repo/services/cyclops";

import { PageHeader } from "@/components/page-header";
import { loadMonitoringView } from "@/lib/monitoring-view";
import { adminPageMetadata, requireAdminPage } from "@/lib/viewer";
import { AlertsDataTable } from "./components/data-table";

export const generateMetadata = adminPageMetadata({
  title: "运维管理系统 - 监控 - 警报",
  description: "运维管理系统监控警报页面",
});

type MonitoringAlertsPageProps = {
  searchParams?: Promise<{
    env?: string | string[];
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
  // layout 和 page 并行渲染：只在 layout 里拦，page 查到的数据仍会进响应
  await requireAdminPage();
  const params = await searchParams;
  const view = await loadMonitoringView(params?.env);
  // 选了集群时，规则的状态只看这个集群的告警实例；没选时看全部
  const alerts = await listAlertRules(
    view.mode === "cluster" ? view.cluster : undefined
  );
  const defaultStatus = normalizeStatus(params?.status);

  return (
    <>
      <PageHeader
        subTitle={
          view.mode === "cluster" ? `集群 ${view.cluster.id}` : undefined
        }
        title="警报规则"
      />
      <AlertsDataTable
        data={alerts}
        defaultStatus={defaultStatus}
        key={defaultStatus.join(",") || "all"}
      />
    </>
  );
}
