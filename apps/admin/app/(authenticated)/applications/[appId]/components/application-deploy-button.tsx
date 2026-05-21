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

type ApplicationDeployButtonProps = {
  applicationName: string;
  className?: string;
  deployTask?: ApplicationDeployTaskSummary;
  mode: "deploy" | "redeploy";
  site: string;
};

type DeployActionResult = Awaited<ReturnType<typeof deployApplicationAction>>;

function isActiveDeployTask(task?: ApplicationDeployTaskSummary) {
  return task?.status === "PENDING" || task?.status === "RUNNING";
}

export function ApplicationDeployButton({
  applicationName,
  className,
  deployTask,
  mode,
  site,
}: ApplicationDeployButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const isDeploying = isPending || isActiveDeployTask(deployTask);
  const isRedeploy = mode === "redeploy";

  const idleLabel = isRedeploy ? "重新部署" : "部署应用";
  const loadingLabel = isRedeploy ? "重新部署中..." : "部署中...";
  const successMessage = isRedeploy ? "重新部署任务已提交" : "部署任务已提交";
  const errorPrefix = isRedeploy ? "重新部署失败" : "部署失败";

  function handleResult(result: DeployActionResult) {
    if (result.success) {
      toast.success(successMessage);
      router.refresh();
      return;
    }

    toast.error(`${errorPrefix}：${result.error.message}`);
  }

  function submit() {
    startTransition(async () => {
      const result = isRedeploy
        ? await redeployApplicationAction({ site })
        : await deployApplicationAction({ site });
      handleResult(result);
    });
  }

  const button = (
    <Button
      className={className}
      disabled={isDeploying}
      onClick={isRedeploy ? undefined : submit}
      type="button"
      variant={isRedeploy ? "outline" : "default"}
    >
      {isRedeploy && <RocketIcon />}
      {isDeploying ? loadingLabel : idleLabel}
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
          <AlertDialogCancel disabled={isDeploying}>取消</AlertDialogCancel>
          <AlertDialogAction disabled={isDeploying} onClick={submit}>
            {isDeploying ? loadingLabel : "确认重新部署"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
