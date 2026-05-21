import { Button } from "@repo/ui";
import { SettingsIcon, UnplugIcon } from "lucide-react";

import type { ApplicationDetail } from "@/features/application";
import { ApplicationDeployButton } from "./application-deploy-button";
import { ApplicationDeployTaskNotifier } from "./application-deploy-task-notifier";
import { ApplicationRefreshButton } from "./application-refresh-button";
import { ApplicationServiceCard } from "./application-service-card";

export function ApplicationServiceList({
  application,
  isDeploying,
}: {
  application: ApplicationDetail;
  isDeploying: boolean;
}) {
  return (
    <div className="space-y-6">
      <ApplicationDeployTaskNotifier deployTask={application.deployTask} />
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <h1 className="font-semibold text-base leading-6">
            {application.name}
          </h1>

          <SettingsIcon className="size-4 text-muted-foreground" />
        </div>
        <div className="flex items-center gap-2">
          <Button
            className="h-9 border-destructive text-destructive hover:text-destructive"
            disabled={isDeploying}
            type="button"
            variant="outline"
          >
            <UnplugIcon />
            卸载应用
          </Button>
          <ApplicationDeployButton
            applicationName={application.name}
            className="h-9"
            deployTask={application.deployTask}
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
            isDeploying={isDeploying}
            key={`${service.type}:${service.name}`}
            service={service}
            site={application.site}
          />
        ))}
      </div>
    </div>
  );
}
