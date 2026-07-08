import { Card } from "@repo/ui";

import { DetailTabBar } from "@/features/application/detail-tabs";

export type LogsErrorStateProps = {
  basePath: string;
  message: string;
};

export function LogsErrorState({ basePath, message }: LogsErrorStateProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <DetailTabBar basePath={basePath} />
      <Card className="flex min-h-0 flex-1 items-center justify-center rounded-lg shadow-sm">
        <div className="rounded-md border border-destructive/50 bg-destructive/10 px-4 py-3 text-destructive text-sm">
          {message}
        </div>
      </Card>
    </div>
  );
}
