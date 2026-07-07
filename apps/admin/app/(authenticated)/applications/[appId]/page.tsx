import { notFound } from "next/navigation";

import { AutoRefresh } from "@/components/auto-refresh";
import { env } from "@/env";
import {
  getApplicationDetail,
  getLatestApplicationOperationLogTasks,
} from "@/features/application";
import { ApplicationDeployLogsAutoOpen } from "./components/application-deploy-logs-auto-open";
import { ApplicationDeployLogsControllerProvider } from "./components/application-deploy-logs-controller";
import { ApplicationDeployLogsDialog } from "./components/application-deploy-logs-dialog";
import { ApplicationEmptyState } from "./components/application-empty-state";
import { ApplicationServiceList } from "./components/application-service-list";
import { isActivePlaybookTask } from "./components/format";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type ApplicationPageProps = {
  readonly params: Promise<{
    readonly appId: string;
  }>;
};

export default async function ApplicationPage({
  params,
}: ApplicationPageProps) {
  const { appId } = await params;
  const application = await getApplicationDetail(appId);

  if (!application) {
    notFound();
  }

  const latestTasks = await getLatestApplicationOperationLogTasks(appId);
  const hasActivePlaybookTask = isActivePlaybookTask(application.deployTask);
  const isInitialDeploying =
    hasActivePlaybookTask && application.deployTask?.action === "deploy";
  const showEmptyState = !(application.isDeployed || isInitialDeploying);

  return (
    <ApplicationDeployLogsControllerProvider>
      <AutoRefresh intervalMs={env.APPLICATION_REFRESH_MS} />
      <ApplicationDeployLogsAutoOpen />
      <ApplicationDeployLogsDialog
        appId={application.id}
        applicationName={application.name}
        latestTasks={latestTasks}
      />
      {showEmptyState ? (
        <ApplicationEmptyState application={application} />
      ) : (
        <ApplicationServiceList
          application={application}
          hasActivePlaybookTask={hasActivePlaybookTask}
          latestTasks={latestTasks}
        />
      )}
    </ApplicationDeployLogsControllerProvider>
  );
}
