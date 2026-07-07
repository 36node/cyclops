"use client";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  toast,
} from "@repo/ui";
import { UnplugIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import type { ApplicationDeployTaskSummary } from "@/features/application";
import { uninstallApplicationAction } from "../action";
import { useOptionalDeployLogsController } from "./application-deploy-logs-controller";
import {
  getPlaybookLoadingLabel,
  isActivePlaybookTask,
  isPlaybookTaskForMode,
} from "./format";

type ApplicationUninstallButtonProps = {
  appId: string;
  applicationName: string;
  className?: string;
  deployTask?: ApplicationDeployTaskSummary;
  isUninstalling?: boolean;
};

export function ApplicationUninstallButton({
  appId,
  applicationName,
  className,
  deployTask,
  isUninstalling = false,
}: ApplicationUninstallButtonProps) {
  const router = useRouter();
  const deployLogsController = useOptionalDeployLogsController();
  const [isPending, startTransition] = useTransition();
  const isDisabled =
    isPending || isUninstalling || isActivePlaybookTask(deployTask);
  const showLoadingLabel =
    isPending ||
    isUninstalling ||
    isPlaybookTaskForMode("uninstall", deployTask);

  const idleLabel = "卸载应用";
  const loadingLabel = getPlaybookLoadingLabel("uninstall");

  function submit() {
    startTransition(async () => {
      const result = await uninstallApplicationAction({ appId });
      if (result.success) {
        toast.success("卸载任务已提交");
        router.refresh();
        deployLogsController?.openWithTask("uninstall", result.data.id);
        return;
      }

      toast.error(`卸载失败：${result.error.message}`);
    });
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          className={className}
          disabled={isDisabled}
          type="button"
          variant="outline"
        >
          <UnplugIcon />
          {showLoadingLabel ? loadingLabel : idleLabel}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>确认卸载应用？</AlertDialogTitle>
          <AlertDialogDescription>
            确定要卸载 {applicationName} 吗？这将删除 namespace 下所有
            Kubernetes 资源，操作不可撤销。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isDisabled}>取消</AlertDialogCancel>
          <AlertDialogAction disabled={isDisabled} onClick={submit}>
            {showLoadingLabel ? loadingLabel : "确认卸载"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
