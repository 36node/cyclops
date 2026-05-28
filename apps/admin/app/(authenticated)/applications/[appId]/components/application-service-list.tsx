import { SettingsIcon } from "lucide-react";
import Link from "next/link";

import type { ApplicationDetail } from "@/features/application";
import { ApplicationDeployButton } from "./application-deploy-button";
import { ApplicationDeployLogsButton } from "./application-deploy-logs-button";
import { ApplicationPlaybookTaskNotifier } from "./application-playbook-task-notifier";
import { ApplicationRefreshButton } from "./application-refresh-button";
import { ApplicationServiceCard } from "./application-service-card";
import { ApplicationUninstallButton } from "./application-uninstall-button";
import { isActivePlaybookTask } from "./format";

export function ApplicationServiceList({
  application,
  hasActivePlaybookTask,
  latestTaskId,
}: {
  application: ApplicationDetail;
  hasActivePlaybookTask: boolean;
  latestTaskId: string | null;
}) {
  const isInitialDeploying =
    hasActivePlaybookTask && application.deployTask?.action === "deploy";
  const isUninstalling =
    (hasActivePlaybookTask && application.deployTask?.action === "uninstall") ||
    application.deployStatus === "TERMINATING";
  const isActionDisabled =
    isUninstalling || isActivePlaybookTask(application.deployTask);

  return (
    <div className="space-y-6">
      <ApplicationPlaybookTaskNotifier deployTask={application.deployTask} />
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <h1 className="font-semibold text-base leading-6">
            {application.name}
          </h1>

          {isActionDisabled ? (
            <button
              aria-label="应用设置"
              className="text-muted-foreground/50"
              disabled
              type="button"
            >
              <SettingsIcon className="size-4" />
            </button>
          ) : (
            <Link
              aria-label="应用设置"
              className="text-muted-foreground hover:text-foreground"
              href={`/applications/${application.site}/settings/variables`}
            >
              <SettingsIcon className="size-4" />
            </Link>
          )}
        </div>
        <div className="flex items-center gap-2">
          <ApplicationUninstallButton
            applicationName={application.name}
            className="h-9 border-destructive text-destructive hover:text-destructive"
            deployTask={application.deployTask}
            isUninstalling={isUninstalling}
            site={application.site}
          />
          <ApplicationDeployButton
            applicationName={application.name}
            className="h-9"
            deployTask={application.deployTask}
            isDisabled={isActionDisabled}
            mode="redeploy"
            site={application.site}
          />
          <ApplicationDeployLogsButton
            className="h-9"
            isDisabled={isUninstalling}
            latestTaskId={latestTaskId}
          />
          <ApplicationRefreshButton />
        </div>
      </div>
      <div className="space-y-4">
        {application.services.map((service) => (
          <ApplicationServiceCard
            appId={application.site}
            hasActivePlaybookTask={hasActivePlaybookTask}
            isInitialDeploying={isInitialDeploying}
            isUninstalling={isUninstalling}
            key={`${service.type}:${service.name}`}
            service={service}
            site={application.site}
          />
        ))}
      </div>
    </div>
  );
}
