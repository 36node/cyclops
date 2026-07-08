import { Card } from "@repo/ui";

import { DetailTabBar } from "@/features/application/detail-tabs";

export type ServiceNotFoundProps = {
  basePath: string;
};

export function ServiceNotFound({ basePath }: ServiceNotFoundProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <DetailTabBar basePath={basePath} />
      <Card className="flex min-h-0 flex-1 items-center justify-center rounded-lg shadow-sm">
        <div className="text-muted-foreground text-sm">此服务已不存在</div>
      </Card>
    </div>
  );
}
