"use client";

import { Card, CardContent, CardHeader, cn, DetailLink } from "@repo/ui";

import type { ApplicationService } from "@/lib/fixtures";
import { ApplicationInstanceStatusIcon } from "./application-instance-status";
import { ApplicationStatusBadge } from "./application-status-badge";
import { emptyText, formatApplicationDate } from "./format";

export function ApplicationServiceCard({
  appId,
  isDeploying,
  isUninstalling,
  service,
}: {
  appId: string;
  isDeploying: boolean;
  isUninstalling: boolean;
  service: ApplicationService;
}) {
  const isPlaybookPlaceholder = isDeploying || isUninstalling;
  const showInstances = !isPlaybookPlaceholder && service.instances.length > 0;
  const showServiceMeta = service.isDeployed && !isUninstalling;

  return (
    <Card className="gap-0 rounded-lg py-0 shadow-none">
      <CardHeader
        className={cn("flex flex-col gap-0 p-6", showInstances && "border-b")}
      >
        <div className="flex w-full items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <h2 className="truncate font-semibold text-2xl leading-8">
              <DetailLink
                className="underline-offset-4 hover:underline"
                href={`/applications/${appId}/services/${service.name}`}
              >
                {service.name}
              </DetailLink>
            </h2>
            <ApplicationStatusBadge
              isDeploying={isDeploying}
              isUninstalling={isUninstalling}
              status={service.status}
            />
          </div>
        </div>
        {showServiceMeta && (
          <div className="mt-1.5 flex w-full items-center justify-between gap-4 text-sm">
            <div className="flex min-w-0 items-center gap-3">
              <span className="truncate">镜像：{emptyText(service.image)}</span>
            </div>
            {!isPlaybookPlaceholder && (
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {formatApplicationDate(service.createdAt)}
              </span>
            )}
          </div>
        )}
      </CardHeader>
      {showInstances && (
        <CardContent className="space-y-4 p-6">
          {service.instances.map((instance) => (
            <div
              className="flex min-w-0 items-center gap-1.5 text-sm"
              key={instance.name}
            >
              <span className="min-w-0 truncate">
                <DetailLink
                  className="text-foreground underline-offset-4 hover:underline"
                  href={`/applications/${appId}/services/${service.name}/instances/${instance.name}`}
                >
                  {instance.name}
                </DetailLink>
                ：{instance.status}
              </span>
              <ApplicationInstanceStatusIcon status={instance.status} />
            </div>
          ))}
        </CardContent>
      )}
    </Card>
  );
}
