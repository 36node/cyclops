import { listAlerts } from "@repo/services/prometheus";

import { PageHeader } from "@/components/page-header";
import { AlertInstanceTable } from "./components/data-table";

type AlertDetailPageProps = {
  readonly params: Promise<{
    readonly ruleId: string;
  }>;
};

export default async function AlertDetailPage({
  params,
}: AlertDetailPageProps) {
  const { ruleId } = await params;
  const [groupName, ruleName] = decodeURIComponent(ruleId).split(":");
  const alerts = await listAlerts(groupName, ruleName);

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
