"use client";

import { Button } from "@repo/ui";
import { FileTextIcon } from "lucide-react";

import { useDeployLogsController } from "./application-deploy-logs-controller";

export function ApplicationDeployLogsButton({
  className,
  isDisabled = false,
  latestTaskId,
}: {
  className?: string;
  isDisabled?: boolean;
  latestTaskId: string | null;
}) {
  const { openWithTask } = useDeployLogsController();

  return (
    <Button
      className={className}
      disabled={isDisabled || latestTaskId === null}
      onClick={() => {
        if (latestTaskId) {
          openWithTask(latestTaskId);
        }
      }}
      type="button"
      variant="outline"
    >
      <FileTextIcon />
      部署日志
    </Button>
  );
}
