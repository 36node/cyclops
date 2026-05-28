import { notFound } from "next/navigation";

import { AutoRefresh } from "@/components/auto-refresh";
import { env } from "@/env";
import {
  type ApplicationDeployTaskSummary,
  getApplicationDetail,
  getLatestApplicationDeployTask,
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

async function resolveLatestDeployTaskId(
  site: string,
  deployTask?: ApplicationDeployTaskSummary
): Promise<string | null> {
  if (deployTask && deployTask.action !== "uninstall") {
    return deployTask.id;
  }

  const latestTask = await getLatestApplicationDeployTask(site);
  return latestTask?.id ?? null;
}

export default async function ApplicationPage({
  params,
}: ApplicationPageProps) {
  const { appId: site } = await params;
  const application = await getApplicationDetail(site);

  if (!application) {
    notFound();
  }

  const latestTaskId = await resolveLatestDeployTaskId(
    site,
    application.deployTask
  );
  const hasActivePlaybookTask = isActivePlaybookTask(application.deployTask);
  const isInitialDeploying =
    hasActivePlaybookTask && application.deployTask?.action === "deploy";
  const showEmptyState = !(application.isDeployed || isInitialDeploying);

  return (
    <ApplicationDeployLogsControllerProvider>
      <AutoRefresh intervalMs={env.APPLICATION_REFRESH_MS} />
      <ApplicationDeployLogsAutoOpen />
      <ApplicationDeployLogsDialog
        applicationName={application.name}
        site={application.site}
      />
      {showEmptyState ? (
        <ApplicationEmptyState application={application} />
      ) : (
        <ApplicationServiceList
          application={application}
          hasActivePlaybookTask={hasActivePlaybookTask}
          latestTaskId={latestTaskId}
        />
      )}
    </ApplicationDeployLogsControllerProvider>
  );
}
