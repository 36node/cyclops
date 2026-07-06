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
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  toast,
} from "@repo/ui";
import {
  RefreshCwIcon,
  RocketIcon,
  ScrollTextIcon,
  SettingsIcon,
  UnplugIcon,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import type { ApplicationDetail, ApplicationService } from "@/lib/fixtures";
import { deployLogLines, uninstallLogLines } from "@/lib/fixtures";
import {
  ApplicationDeployLogsDialog,
  type MockTaskStatus,
} from "./application-deploy-logs-dialog";
import { ApplicationServiceCard } from "./application-service-card";
import gearImg from "./gear.png";

type TaskMode = "deploy" | "uninstall";

const LOG_LINE_INTERVAL_MS = 160;

function newTaskId() {
  return Math.random().toString(16).slice(2, 8).toUpperCase();
}

/** 部署完成后，将 fixture 中的服务转换为"运行中"形态 */
function toDeployedServices(
  appId: string,
  services: ApplicationService[]
): ApplicationService[] {
  return services.map((service) => ({
    ...service,
    status: "RUNNING",
    isDeployed: true,
    image: service.image ?? `harbor.example.com/${appId}/${service.name}:1.0.0`,
    createdAt: service.createdAt ?? new Date().toISOString(),
    instances:
      service.instances.length > 0
        ? service.instances
        : [{ name: `${service.name}-6f7d9c54b8-mock1`, status: "Running" }],
  }));
}

/** 卸载完成后，将服务重置为"待部署"形态 */
function toUninstalledServices(
  services: ApplicationService[]
): ApplicationService[] {
  return services.map((service) => ({
    ...service,
    status: "PENDING",
    isDeployed: false,
    image: null,
    createdAt: null,
    instances: [],
  }));
}

export function ApplicationDetailMock({
  application,
}: {
  application: ApplicationDetail;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [deployed, setDeployed] = useState(application.isDeployed);
  const [services, setServices] = useState(application.services);
  const [activeMode, setActiveMode] = useState<TaskMode | null>(null);

  const [logsOpen, setLogsOpen] = useState(false);
  const [logLines, setLogLines] = useState<string[]>([]);
  const [taskStatus, setTaskStatus] = useState<MockTaskStatus | null>(null);
  const [taskId, setTaskId] = useState<string | null>(null);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const hasAutoOpenedRef = useRef(false);

  // 切换应用（appId 变化）时重置本地状态
  useEffect(() => {
    setDeployed(application.isDeployed);
    setServices(application.services);
    setActiveMode(null);
    setLogsOpen(false);
    setLogLines([]);
    setTaskStatus(null);
    setTaskId(null);
  }, [application]);

  useEffect(
    () => () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    },
    []
  );

  const runTask = useCallback(
    (mode: TaskMode) => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }

      const sourceLines =
        mode === "deploy" ? deployLogLines : uninstallLogLines;

      setActiveMode(mode);
      setTaskId(newTaskId());
      setTaskStatus("RUNNING");
      setLogLines([]);
      setLogsOpen(true);

      let cursor = 0;
      timerRef.current = setInterval(() => {
        cursor += 1;
        setLogLines(sourceLines.slice(0, cursor));

        if (cursor < sourceLines.length) {
          return;
        }

        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setTaskStatus("SUCCEEDED");
        setActiveMode(null);

        if (mode === "deploy") {
          setDeployed(true);
          setServices((previous) =>
            toDeployedServices(application.id, previous)
          );
          toast.success("部署任务已完成");
        } else {
          setDeployed(false);
          setServices((previous) => toUninstalledServices(previous));
          toast.success("卸载任务已完成");
        }
      }, LOG_LINE_INTERVAL_MS);
    },
    [application.id]
  );

  // 支持从应用设置页跳转过来自动打开部署日志（对齐 admin 的 open-deploy-logs 查询参数）
  useEffect(() => {
    if (hasAutoOpenedRef.current) {
      return;
    }
    if (searchParams.get("open-deploy-logs") === "1") {
      hasAutoOpenedRef.current = true;
      router.replace(`/applications/${application.id}`);
      runTask("deploy");
    }
  }, [searchParams, router, application.id, runTask]);

  function showLastLogs() {
    if (!taskId) {
      // 尚无本次会话任务时，展示一份历史成功日志
      setTaskId(newTaskId());
      setTaskStatus("SUCCEEDED");
      setLogLines(deployLogLines);
    }
    setLogsOpen(true);
  }

  const isBusy = activeMode !== null;
  const isDeploying = activeMode === "deploy";
  const isUninstalling = activeMode === "uninstall";

  return (
    <>
      <ApplicationDeployLogsDialog
        applicationName={application.name}
        lines={logLines}
        onOpenChange={setLogsOpen}
        open={logsOpen}
        status={taskStatus}
        taskId={taskId}
      />

      {deployed || isDeploying ? (
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <h1 className="font-semibold text-base leading-6">
                {application.name}
              </h1>
              {isBusy ? (
                <button
                  aria-label="应用设置"
                  className="text-muted-foreground/50"
                  disabled
                  type="button"
                >
                  <SettingsIcon className="size-4" />
                </button>
              ) : (
                <Link
                  aria-label="应用设置"
                  className="text-muted-foreground hover:text-foreground"
                  href={`/applications/${application.id}/settings/variables`}
                >
                  <SettingsIcon className="size-4" />
                </Link>
              )}
            </div>
            <div className="flex items-center gap-2">
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    className="h-9 border-destructive text-destructive hover:text-destructive"
                    disabled={isBusy}
                    type="button"
                    variant="outline"
                  >
                    <UnplugIcon />
                    {isUninstalling ? "卸载中..." : "卸载应用"}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>确认卸载应用？</AlertDialogTitle>
                    <AlertDialogDescription>
                      确定要卸载 {application.name}{" "}
                      吗？这将删除应用的所有服务与实例。
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={isBusy}>
                      取消
                    </AlertDialogCancel>
                    <AlertDialogAction
                      disabled={isBusy}
                      onClick={() => runTask("uninstall")}
                    >
                      确认卸载
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>

              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    className="h-9"
                    disabled={isBusy}
                    type="button"
                    variant="outline"
                  >
                    <RocketIcon />
                    {isDeploying ? "部署中..." : "重新部署"}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>确认重新部署应用？</AlertDialogTitle>
                    <AlertDialogDescription>
                      确定要重新部署 {application.name}{" "}
                      吗？这将根据当前部署脚本重新创建所有服务。
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={isBusy}>
                      取消
                    </AlertDialogCancel>
                    <AlertDialogAction
                      disabled={isBusy}
                      onClick={() => runTask("deploy")}
                    >
                      确认重新部署
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>

              <Button
                className="h-9"
                disabled={isUninstalling}
                onClick={showLastLogs}
                type="button"
                variant="outline"
              >
                <ScrollTextIcon />
                部署日志
              </Button>

              <Tooltip delayDuration={1500}>
                <TooltipTrigger asChild>
                  <Button
                    aria-label="刷新"
                    className="size-7"
                    onClick={() => {
                      router.refresh();
                      toast.info("设计稿：已刷新（模拟数据不会变化）");
                    }}
                    size="icon"
                    variant="ghost"
                  >
                    <RefreshCwIcon
                      className="size-4 text-foreground/80 hover:text-foreground"
                      strokeWidth={1.5}
                    />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>刷新</TooltipContent>
              </Tooltip>
            </div>
          </div>
          <div className="space-y-4">
            {services.map((service) => (
              <ApplicationServiceCard
                appId={application.id}
                isDeploying={isDeploying}
                isUninstalling={isUninstalling}
                key={`${service.type}:${service.name}`}
                service={service}
              />
            ))}
          </div>
        </div>
      ) : (
        <div>
          <div className="flex h-9 items-center gap-2">
            <h1 className="font-semibold text-base leading-6">
              {application.name}
            </h1>
            <Link
              aria-label="应用设置"
              className="text-muted-foreground hover:text-foreground"
              href={`/applications/${application.id}/settings/variables`}
            >
              <SettingsIcon className="size-4" />
            </Link>
          </div>
          <div className="flex min-h-[calc(100svh-180px)] items-center justify-center">
            <div className="flex w-[350px] flex-col items-center text-center">
              <div className="mb-8">
                <Image alt="no-deploy" height={160} src={gearImg} width={160} />
              </div>
              <h2 className="font-semibold text-2xl text-foreground">
                暂未部署
              </h2>
              <p className="mt-2 text-muted-foreground text-sm">
                请点击下方按钮部署应用
              </p>
              <div className="mt-6 flex w-full flex-col gap-4">
                <Button
                  className="h-9 w-full"
                  disabled={isBusy}
                  onClick={() => runTask("deploy")}
                  type="button"
                >
                  {isDeploying ? "部署中..." : "部署应用"}
                </Button>
                <Button
                  asChild
                  className="h-9 w-full"
                  type="button"
                  variant="outline"
                >
                  <Link
                    href={`/applications/${application.id}/settings/variables`}
                  >
                    配置应用
                  </Link>
                </Button>
              </div>
              <span className="sr-only">{application.name}</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
