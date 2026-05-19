import { Button } from "@repo/ui";
import { RocketIcon, SettingsIcon, UnplugIcon } from "lucide-react";

import type { ApplicationDetail } from "@/features/application";
import { ApplicationRefreshButton } from "./application-refresh-button";
import { ApplicationServiceCard } from "./application-service-card";

export function ApplicationServiceList({
  application,
}: {
  application: ApplicationDetail;
}) {
  return (
    <div className="space-y-6">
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
            type="button"
            variant="outline"
          >
            <UnplugIcon />
            卸载应用
          </Button>
          <Button className="h-9" type="button" variant="outline">
            <RocketIcon />
            重新部署
          </Button>
          <ApplicationRefreshButton />
        </div>
      </div>
      <div className="space-y-4">
        {application.services.map((service) => (
          <ApplicationServiceCard
            appId={application.site}
            key={`${service.type}:${service.name}`}
            service={service}
            site={application.site}
          />
        ))}
      </div>
    </div>
  );
}
