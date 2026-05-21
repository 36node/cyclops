import { Card, CardContent, CardHeader, cn, DetailLink } from "@repo/ui";

import type { ApplicationService } from "@/features/application";
import { ApplicationInstanceStatusIcon } from "./application-instance-status";
import { ApplicationServiceMenu } from "./application-service-menu";
import { ApplicationStatusBadge } from "./application-status-badge";
import { emptyText, formatApplicationDate } from "./format";

export function ApplicationServiceCard({
  appId,
  isDeploying,
  service,
  site,
}: {
  appId: string;
  isDeploying: boolean;
  service: ApplicationService;
  site: string;
}) {
  const showInstances = !isDeploying && service.instances.length > 0;

  return (
    <Card className="gap-0 rounded-lg py-0 shadow-none">
      <CardHeader
        className={cn("flex flex-col gap-0 p-6", showInstances && "border-b")}
      >
        <div className="flex w-full items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <h2 className="font-semibold text-2xl leading-8">{service.name}</h2>
            <ApplicationStatusBadge
              isDeploying={isDeploying}
              status={service.status}
            />
          </div>
          {!isDeploying && service.isDeployed && (
            <ApplicationServiceMenu service={service} site={site} />
          )}
        </div>
        {service.isDeployed && (
          <div className="mt-1.5 flex w-full items-center justify-between gap-4 text-sm">
            <div className="flex min-w-0 items-center gap-3">
              <span className="truncate">镜像：{emptyText(service.image)}</span>
            </div>
            {!isDeploying && (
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
              <span className="truncate">
                {instance.name}：{instance.status}
              </span>
              <ApplicationInstanceStatusIcon status={instance.status} />
              <DetailLink
                className="shrink-0 text-foreground"
                href={`/applications/${appId}/services/${service.name}/instances/${instance.name}`}
              >
                详情
              </DetailLink>
            </div>
          ))}
        </CardContent>
      )}
    </Card>
  );
}
