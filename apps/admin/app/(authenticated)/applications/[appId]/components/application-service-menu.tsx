"use client";

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  toast,
} from "@repo/ui";
import { EllipsisIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import type { ApplicationService } from "@/features/application";
import {
  disableCronJobApplicationServiceAction,
  enableCronJobApplicationServiceAction,
  restartApplicationServiceAction,
  stopApplicationServiceAction,
} from "../action";

type ApplicationServiceMenuProps = {
  appId: string;
  service: ApplicationService;
};

type ActionType = "disable" | "enable" | "restart" | "stop";
type ServiceActionResult = Awaited<
  ReturnType<typeof stopApplicationServiceAction>
>;

const actionLabel: Record<ActionType, string> = {
  disable: "禁用",
  enable: "启用",
  restart: "重启",
  stop: "停止",
};

function actionSuccessMessage(action: ActionType) {
  return `服务${actionLabel[action]}操作已提交`;
}

function actionErrorMessage(action: ActionType, message: string) {
  return `服务${actionLabel[action]}失败：${message}`;
}

export function ApplicationServiceMenu({
  appId,
  service,
}: ApplicationServiceMenuProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const input = {
    appId,
    serviceName: service.name,
    serviceType: service.type,
  };

  function runAction(action: ActionType): Promise<ServiceActionResult> {
    if (action === "stop") {
      return stopApplicationServiceAction(input);
    }

    if (action === "restart") {
      return restartApplicationServiceAction(input);
    }

    if (action === "enable") {
      return enableCronJobApplicationServiceAction(input);
    }

    return disableCronJobApplicationServiceAction(input);
  }

  function handleAction(action: ActionType) {
    startTransition(async () => {
      const result = await runAction(action);

      if (result.success) {
        toast.success(actionSuccessMessage(action));
        router.refresh();
        return;
      }

      toast.error(actionErrorMessage(action, result.error.message));
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label={`${service.name} 更多操作`}
          className="mt-1 size-7 text-muted-foreground"
          disabled={isPending}
          size="icon"
          type="button"
          variant="ghost"
        >
          <EllipsisIcon className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="font-semibold">
          更多操作
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {service.type === "CronJob" ? (
          <>
            <DropdownMenuItem
              disabled={isPending || service.status !== "DISABLED"}
              onClick={() => handleAction("enable")}
            >
              启用
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={isPending || service.status === "DISABLED"}
              onClick={() => handleAction("disable")}
            >
              禁用
            </DropdownMenuItem>
          </>
        ) : (
          <>
            <DropdownMenuItem
              disabled={isPending}
              onClick={() => handleAction("restart")}
            >
              重启
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={isPending}
              onClick={() => handleAction("stop")}
            >
              停止
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
