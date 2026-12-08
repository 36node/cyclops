"use client";

import type {
  DeploymentTarget,
  ServiceActionInput,
  TargetRef,
  Workload,
} from "@repo/services/deploy";
import { Badge, Button, confirm, toast } from "@repo/ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/shadcn/table";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import {
  describeInstanceAction,
  readLogsAction,
  serviceAction,
} from "@/features/deploy/action";
import { OutputDialog } from "./output-dialog";

const LOG_REFRESH_MS = 3000;

type Viewing =
  | { kind: "logs"; service?: string; instance?: string }
  | { kind: "describe"; instance: string };

/** 取日志或 describe 的文本；失败时返回错误说明 */
async function fetchOutput(ref: TargetRef, viewing: Viewing): Promise<string> {
  if (viewing.kind === "describe") {
    const result = await describeInstanceAction({
      ...ref,
      instance: viewing.instance,
    });
    return result.success
      ? result.data || "（没有输出）"
      : `读取失败：${result.error.message}`;
  }
  const result = await readLogsAction({
    ...ref,
    service: viewing.service,
    instance: viewing.instance,
    tail: 300,
  });
  return result.success
    ? result.data.join("\n") || "（没有输出）"
    : `读取失败：${result.error.message}`;
}

type ServicesPanelProps = { target: DeploymentTarget; deployed: boolean };

function WorkloadActions({
  workload,
  disabled,
  onAction,
  onLogs,
}: {
  workload: Workload;
  disabled: boolean;
  onAction: (
    input:
      | { action: "restart" }
      | { action: "scale"; replicas: number }
      | { action: "suspend"; suspended: boolean },
    done: string
  ) => void;
  onLogs: () => void;
}) {
  const isCronJob = workload.kind === "CronJob";
  const scalable = ["Deployment", "StatefulSet", "Service"].includes(
    workload.kind
  );
  const stopped =
    workload.desired === 0 ||
    (workload.kind === "Service" && workload.ready === 0);

  return (
    <div className="flex items-center gap-2">
      <Button onClick={onLogs} size="sm" variant="ghost">
        日志
      </Button>
      {isCronJob ? (
        <Button
          disabled={disabled}
          onClick={() =>
            onAction(
              { action: "suspend", suspended: !workload.suspended },
              workload.suspended ? "已恢复" : "已暂停"
            )
          }
          size="sm"
          variant="outline"
        >
          {workload.suspended ? "恢复" : "暂停"}
        </Button>
      ) : (
        <Button
          disabled={disabled || stopped}
          onClick={async () => {
            const yes = await confirm({
              title: `重启 ${workload.name}？`,
              description:
                "这个服务的实例会逐个换成新的，只有一个实例时会有短暂中断。",
              confirmText: "重启",
            });
            if (yes) {
              onAction({ action: "restart" }, "已重启");
            }
          }}
          size="sm"
          variant="outline"
        >
          重启
        </Button>
      )}
      {scalable && (
        <Button
          disabled={disabled}
          onClick={() =>
            onAction(
              { action: "scale", replicas: stopped ? 1 : 0 },
              stopped ? "已启动" : "已停止"
            )
          }
          size="sm"
          variant="outline"
        >
          {stopped ? "启动" : "停止"}
        </Button>
      )}
    </div>
  );
}

export function ServicesPanel({ target, deployed }: ServicesPanelProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const [output, setOutput] = useState("加载中…");
  const ref = {
    appId: target.appId,
    environmentId: target.environmentId,
    profile: target.profile,
  };
  const workloads = target.live?.workloads ?? [];

  const run = (
    service: string,
    input:
      | { action: "restart" }
      | { action: "scale"; replicas: number }
      | { action: "suspend"; suspended: boolean },
    done: string
  ) => {
    startTransition(async () => {
      const result = await serviceAction({
        ...ref,
        service,
        ...input,
      } as ServiceActionInput);
      if (result.success) {
        toast.success(`${service}：${done}`);
        router.refresh();
      } else {
        toast.error(result.error.message);
      }
    });
  };

  // 打开日志后按固定间隔重新取最近的输出；describe 只取一次
  // biome-ignore lint/correctness/useExhaustiveDependencies: ref 的三个字段在页面生命周期内不变
  useEffect(() => {
    if (!viewing) {
      return;
    }
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setOutput("加载中…");

    const load = async () => {
      const text = await fetchOutput(ref, viewing);
      if (stopped) {
        return;
      }
      setOutput(text);
      if (viewing.kind === "logs") {
        timer = setTimeout(load, LOG_REFRESH_MS);
      }
    };
    load();

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [viewing]);

  if (!deployed) {
    return (
      <p className="py-6 text-muted-foreground text-sm">应用当前没有部署。</p>
    );
  }
  if (!target.live) {
    return (
      <p className="py-6 text-muted-foreground text-sm">
        还没有收到 agent 上报的状态（集群离线，或刚部署完）。
      </p>
    );
  }

  return (
    <div className="space-y-6 pt-2">
      {workloads.map((workload) => (
        <div
          className="rounded-lg border"
          key={`${workload.kind}/${workload.name}`}
        >
          <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
            <div className="flex items-center gap-3">
              <span className="font-medium">{workload.name}</span>
              <span className="text-muted-foreground text-xs">
                {workload.kind}
              </span>
              {workload.kind === "CronJob" ? (
                <Badge variant={workload.suspended ? "secondary" : "default"}>
                  {workload.suspended ? "已暂停" : workload.schedule}
                </Badge>
              ) : (
                <Badge
                  variant={
                    workload.ready >= workload.desired && workload.desired > 0
                      ? "default"
                      : "outline"
                  }
                >
                  {workload.ready}/{workload.desired}
                </Badge>
              )}
            </div>
            <WorkloadActions
              disabled={pending}
              onAction={(input, done) => run(workload.name, input, done)}
              onLogs={() =>
                setViewing({ kind: "logs", service: workload.name })
              }
              workload={workload}
            />
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>实例</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>重启次数</TableHead>
                <TableHead>镜像</TableHead>
                <TableHead>启动时间</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {workload.instances.length === 0 && (
                <TableRow>
                  <TableCell className="text-muted-foreground" colSpan={6}>
                    没有运行中的实例
                  </TableCell>
                </TableRow>
              )}
              {workload.instances.map((instance) => (
                <TableRow key={instance.name}>
                  <TableCell className="font-mono text-xs">
                    {instance.name}
                  </TableCell>
                  <TableCell>
                    <Badge variant={instance.ready ? "default" : "outline"}>
                      {instance.status}
                    </Badge>
                  </TableCell>
                  <TableCell>{instance.restarts}</TableCell>
                  <TableCell className="text-xs">{instance.image}</TableCell>
                  <TableCell className="text-xs">
                    {instance.startedAt}
                  </TableCell>
                  <TableCell className="space-x-2 text-right">
                    <Button
                      onClick={() =>
                        setViewing({ kind: "logs", instance: instance.name })
                      }
                      size="sm"
                      variant="ghost"
                    >
                      日志
                    </Button>
                    <Button
                      onClick={() =>
                        setViewing({
                          kind: "describe",
                          instance: instance.name,
                        })
                      }
                      size="sm"
                      variant="ghost"
                    >
                      详情
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ))}
      <OutputDialog
        description={
          viewing?.kind === "logs"
            ? `${viewing.instance ?? viewing.service}，最近 300 行，每 3 秒刷新`
            : (viewing?.instance ?? "")
        }
        onClose={() => setViewing(null)}
        open={!!viewing}
        text={output}
        title={viewing?.kind === "describe" ? "实例详情" : "日志"}
      />
    </div>
  );
}
