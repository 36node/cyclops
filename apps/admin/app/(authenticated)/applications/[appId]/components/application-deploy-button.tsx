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
import { RocketIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import type { ApplicationDeployTaskSummary } from "@/features/application";
import { deployApplicationAction, redeployApplicationAction } from "../action";
import { useOptionalDeployLogsController } from "./application-deploy-logs-controller";
import {
  getPlaybookLoadingLabel,
  isActivePlaybookTask,
  isPlaybookTaskForMode,
} from "./format";

type ApplicationDeployButtonProps = {
  appId: string;
  applicationName: string;
  className?: string;
  deployTask?: ApplicationDeployTaskSummary;
  isDisabled?: boolean;
  mode: "deploy" | "redeploy";
};

type DeployActionResult = Awaited<ReturnType<typeof deployApplicationAction>>;

export function ApplicationDeployButton({
  appId,
  applicationName,
  className,
  deployTask,
  isDisabled: isExternallyDisabled = false,
  mode,
}: ApplicationDeployButtonProps) {
  const router = useRouter();
  const deployLogsController = useOptionalDeployLogsController();
  const [isPending, startTransition] = useTransition();
  const isDisabled =
    isExternallyDisabled || isPending || isActivePlaybookTask(deployTask);
  const showLoadingLabel = isPending || isPlaybookTaskForMode(mode, deployTask);
  const isRedeploy = mode === "redeploy";

  const idleLabel = isRedeploy ? "重新部署" : "部署应用";
  const loadingLabel = getPlaybookLoadingLabel(mode);
  const successMessage = isRedeploy ? "重新部署任务已提交" : "部署任务已提交";
  const errorPrefix = isRedeploy ? "重新部署失败" : "部署失败";

  function handleResult(result: DeployActionResult) {
    if (result.success) {
      toast.success(successMessage);
      router.refresh();
      deployLogsController?.openWithTask("deploy", result.data.id);
      return;
    }

    toast.error(`${errorPrefix}：${result.error.message}`);
  }

  function submit() {
    startTransition(async () => {
      const result = isRedeploy
        ? await redeployApplicationAction({ appId })
        : await deployApplicationAction({ appId });
      handleResult(result);
    });
  }

  const button = (
    <Button
      className={className}
      disabled={isDisabled}
      onClick={isRedeploy ? undefined : submit}
      type="button"
      variant={isRedeploy ? "outline" : "default"}
    >
      {isRedeploy && <RocketIcon />}
      {showLoadingLabel ? loadingLabel : idleLabel}
    </Button>
  );

  if (!isRedeploy) {
    return button;
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{button}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>确认重新部署应用？</AlertDialogTitle>
          <AlertDialogDescription>
            确定要重新部署 {applicationName}{" "}
            吗？这将根据当前部署脚本重新创建所有服务。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isDisabled}>取消</AlertDialogCancel>
          <AlertDialogAction disabled={isDisabled} onClick={submit}>
            {showLoadingLabel ? loadingLabel : "确认重新部署"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
