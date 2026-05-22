import { SettingsIcon } from "lucide-react";

import type { ApplicationDetail } from "@/features/application";
import { ApplicationDeployButton } from "./application-deploy-button";
import { ApplicationPlaybookTaskNotifier } from "./application-playbook-task-notifier";
import { ApplicationRefreshButton } from "./application-refresh-button";
import { ApplicationServiceCard } from "./application-service-card";
import { ApplicationUninstallButton } from "./application-uninstall-button";

export function ApplicationServiceList({
  application,
  hasActivePlaybookTask,
}: {
  application: ApplicationDetail;
  hasActivePlaybookTask: boolean;
}) {
  const isInitialDeploying =
    hasActivePlaybookTask && application.deployTask?.action === "deploy";
  const isUninstalling =
    (hasActivePlaybookTask && application.deployTask?.action === "uninstall") ||
    application.deployStatus === "TERMINATING";

  return (
    <div className="space-y-6">
      <ApplicationPlaybookTaskNotifier deployTask={application.deployTask} />
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <h1 className="font-semibold text-base leading-6">
            {application.name}
          </h1>

          <SettingsIcon className="size-4 text-muted-foreground" />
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
            isDisabled={isUninstalling}
            mode="redeploy"
            site={application.site}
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
