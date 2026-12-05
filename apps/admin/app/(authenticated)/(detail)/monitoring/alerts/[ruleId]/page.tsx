import { listAlerts } from "@repo/services/cyclops";

import { PageHeader } from "@/components/page-header";
import { loadMonitoringView } from "@/lib/monitoring-view";
import { AlertInstanceTable } from "./components/data-table";

type AlertDetailPageProps = {
  readonly params: Promise<{
    readonly ruleId: string;
  }>;
  readonly searchParams?: Promise<{ env?: string | string[] }>;
};

export default async function AlertDetailPage({
  params,
  searchParams,
}: AlertDetailPageProps) {
  const { ruleId } = await params;
  const [groupName, ruleName] = decodeURIComponent(ruleId).split(":");
  const view = await loadMonitoringView((await searchParams)?.env);
  const alerts = await listAlerts(
    groupName,
    ruleName,
    view.mode === "cluster" ? view.cluster : undefined
  );

  return (
    <div>
      <PageHeader
        back
        backClassName="text-muted-foreground"
        title={`${ruleName ?? ruleId}的警报`}
      />
      <AlertInstanceTable data={alerts} />
    </div>
  );
}
