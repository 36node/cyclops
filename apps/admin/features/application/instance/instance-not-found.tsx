import { Card } from "@repo/ui";

import { InstanceTabBar } from "./instance-tab-bar";

export type InstanceNotFoundProps = {
  basePath: string;
};

export function InstanceNotFound({ basePath }: InstanceNotFoundProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <InstanceTabBar basePath={basePath} />
      <Card className="flex min-h-0 flex-1 items-center justify-center rounded-lg shadow-sm">
        <div className="text-muted-foreground text-sm">此实例已不存在</div>
      </Card>
    </div>
  );
}
