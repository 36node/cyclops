"use client";

import { Button } from "@repo/ui";
import { ScrollTextIcon } from "lucide-react";

import type {
  ApplicationOperationLogTasks,
  ApplicationPlaybookAction,
} from "@/features/application";
import { useDeployLogsController } from "./application-deploy-logs-controller";

function resolveLatestAction(
  latestTasks: ApplicationOperationLogTasks
): ApplicationPlaybookAction {
  const deployUpdatedAt = latestTasks.deploy?.updatedAt;
  const uninstallUpdatedAt = latestTasks.uninstall?.updatedAt;

  if (!(deployUpdatedAt || uninstallUpdatedAt)) {
    return "deploy";
  }
  if (!deployUpdatedAt) {
    return "uninstall";
  }
  if (!uninstallUpdatedAt) {
    return "deploy";
  }

  return new Date(uninstallUpdatedAt).getTime() >
    new Date(deployUpdatedAt).getTime()
    ? "uninstall"
    : "deploy";
}

export function ApplicationDeployLogsButton({
  className,
  isDisabled = false,
  latestTasks,
}: {
  className?: string;
  isDisabled?: boolean;
  latestTasks: ApplicationOperationLogTasks;
}) {
  const { openWithAction, openWithTask } = useDeployLogsController();
  const latestAction = resolveLatestAction(latestTasks);
  const latestTask = latestTasks[latestAction];

  return (
    <Button
      className={className}
      disabled={isDisabled}
      onClick={() => {
        if (latestTask) {
          openWithTask(latestAction, latestTask.id);
          return;
        }
        openWithAction(latestAction);
      }}
      type="button"
      variant="outline"
    >
      <ScrollTextIcon />
      操作日志
    </Button>
  );
}
