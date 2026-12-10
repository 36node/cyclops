"use client";

import type {
  AppDetail,
  ServiceActionInput,
  TargetRef,
  Workload,
} from "@repo/services/deploy";
import {
  Button,
  cn,
  confirm,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  toast,
} from "@repo/ui";
import { ChevronRightIcon, MoreHorizontalIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { OutputDialog } from "@/app/(authenticated)/deploy/apps/[appId]/[environmentId]/[profile]/components/output-dialog";
import { Tag } from "@/components/design/tag";
import { formatTime } from "@/features/apps";
import {
  describeInstanceAction,
  serviceAction,
} from "@/features/deploy/action";
import {
  describeWorkload,
  instanceDotClass,
  instanceStatusLabel,
  isCronJob,
  isStopped,
  workloadRestarts,
  workloadStartedAt,
  workloadStatus,
} from "./workload-format";

type Instance = Workload["instances"][number];

type ServiceCommand =
  | { action: "restart" }
  | { action: "scale"; replicas: number }
  | { action: "suspend"; suspended: boolean };

type ServicesPanelProps = {
  app: AppDetail;
  /** 最近一次操作是成功或失败的部署（不是卸载，也不是还在进行） */
  deployed: boolean;
  /** 到「日志」里看这个服务（或它的一个实例） */
  onLogs: (service: string, instance?: string) => void;
};

const APP_PROFILE = "default";
const MAX_REPLICAS = 100;
const SCALABLE_KINDS = ["Deployment", "StatefulSet", "Service"];
const GRID =
  "grid grid-cols-[minmax(240px,2fr)_130px_180px_70px_150px_200px] items-center gap-x-3 px-4";
const GHOST = "h-[30px] rounded-lg px-2.5 text-[13px]";

function formatStarted(value: string | undefined): string {
  if (!value) {
    return "—";
  }
  return Number.isNaN(Date.parse(value)) ? value : formatTime(value);
}

function ScaleDialog({
  workload,
  busy,
  onClose,
  onSubmit,
}: {
  workload: Workload | null;
  busy: boolean;
  onClose: () => void;
  onSubmit: (workload: Workload, replicas: number) => void;
}) {
  const [text, setText] = useState("");
  useEffect(() => {
    if (workload) {
      setText(String(workload.desired));
    }
  }, [workload]);
  const replicas = Number(text);
  const valid =
    text.trim() !== "" &&
    Number.isInteger(replicas) &&
    replicas >= 0 &&
    replicas <= MAX_REPLICAS;

  return (
    <Dialog
      onOpenChange={(open) => !open && onClose()}
      open={workload !== null}
    >
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>调整 {workload?.name} 的副本数</DialogTitle>
          <DialogDescription>
            现在是 {workload?.desired} 个。改成 0 就是停止。下次部署会按 Helm
            values 里的设置重新来。
          </DialogDescription>
        </DialogHeader>
        <Input
          aria-label="副本数"
          className="max-w-32"
          max={MAX_REPLICAS}
          min={0}
          onChange={(event) => setText(event.target.value)}
          type="number"
          value={text}
        />
        <DialogFooter>
          <Button onClick={onClose} variant="outline">
            取消
          </Button>
          <Button
            disabled={busy || !valid}
            onClick={() => workload && onSubmit(workload, replicas)}
          >
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 「⋯」里的操作：调整副本数、停止 / 启动。定时任务和不能调副本数的类型没有 */
function MoreMenu({
  workload,
  disabled,
  onScale,
  onStop,
  onStart,
}: {
  workload: Workload;
  disabled: boolean;
  onScale: () => void;
  onStop: () => void;
  onStart: () => void;
}) {
  if (!SCALABLE_KINDS.includes(workload.kind)) {
    return <span aria-hidden className="w-[34px]" />;
  }
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label="更多操作"
          className={cn(GHOST, "w-[34px] px-0")}
          disabled={disabled}
          variant="ghost"
        >
          <MoreHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[168px]">
        <DropdownMenuItem onSelect={onScale}>调整副本数</DropdownMenuItem>
        {isStopped(workload) ? (
          <DropdownMenuItem onSelect={onStart}>启动</DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            className="text-red-700 focus:text-red-700 dark:text-red-400 dark:focus:text-red-400"
            onSelect={onStop}
          >
            停止
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MainAction({
  workload,
  disabled,
  onCommand,
}: {
  workload: Workload;
  disabled: boolean;
  onCommand: (command: ServiceCommand, done: string) => void;
}) {
  if (isCronJob(workload)) {
    return (
      <Button
        className={GHOST}
        disabled={disabled}
        onClick={() =>
          onCommand(
            { action: "suspend", suspended: !workload.suspended },
            workload.suspended ? "已恢复" : "已暂停"
          )
        }
        variant="ghost"
      >
        {workload.suspended ? "恢复" : "暂停"}
      </Button>
    );
  }
  return (
    <Button
      className={GHOST}
      disabled={disabled || isStopped(workload)}
      onClick={async () => {
        const yes = await confirm({
          title: `重启 ${workload.name}？`,
          description:
            "这个服务的实例会逐个换成新的，只有一个实例时会有短暂中断。",
          confirmText: "重启",
        });
        if (yes) {
          onCommand({ action: "restart" }, "已重启");
        }
      }}
      variant="ghost"
    >
      重启
    </Button>
  );
}

function ServiceRow({
  workload,
  version,
  open,
  disabled,
  onToggle,
  onLogs,
  onCommand,
  onScale,
}: {
  workload: Workload;
  version: string | null;
  open: boolean;
  disabled: boolean;
  onToggle: () => void;
  onLogs: () => void;
  onCommand: (command: ServiceCommand, done: string) => void;
  onScale: () => void;
}) {
  const status = workloadStatus(workload);
  const stop = async () => {
    const yes = await confirm({
      title: `停止 ${workload.name}？`,
      description:
        "副本数会改成 0，这个服务的实例全部停掉。之后可以在这里再启动。",
      confirmText: "停止",
    });
    if (yes) {
      onCommand({ action: "scale", replicas: 0 }, "已停止");
    }
  };

  return (
    <div className={cn(GRID, "min-h-14 border-t text-sm")}>
      <div className="flex min-w-0 items-center gap-2">
        <button
          aria-expanded={open}
          aria-label="展开或收起实例"
          className="flex size-6 shrink-0 items-center justify-center text-muted-foreground"
          onClick={onToggle}
          type="button"
        >
          <ChevronRightIcon
            aria-hidden
            className={cn("size-3.5 transition-transform", open && "rotate-90")}
            strokeWidth={2.2}
          />
        </button>
        <span className="truncate font-semibold">{workload.name}</span>
        <span className="shrink-0 text-[13px] text-muted-foreground">
          {describeWorkload(workload)}
        </span>
      </div>
      <span>
        <Tag tone={status.tone}>{status.label}</Tag>
      </span>
      <span className="min-w-0 truncate" title={version ?? undefined}>
        {version ?? "—"}
      </span>
      <span>{workloadRestarts(workload)}</span>
      <span className="text-[13px]">
        {formatStarted(workloadStartedAt(workload))}
      </span>
      <div className="flex items-center justify-end gap-0.5">
        <Button className={GHOST} onClick={onLogs} variant="ghost">
          日志
        </Button>
        <MainAction
          disabled={disabled}
          onCommand={onCommand}
          workload={workload}
        />
        <MoreMenu
          disabled={disabled}
          onScale={onScale}
          onStart={() => onCommand({ action: "scale", replicas: 1 }, "已启动")}
          onStop={stop}
          workload={workload}
        />
      </div>
    </div>
  );
}

function InstanceRow({
  instance,
  version,
  onLogs,
  onDescribe,
}: {
  instance: Instance;
  version: string | null;
  onLogs: () => void;
  onDescribe: () => void;
}) {
  const plain = cn(GHOST, "font-normal text-neutral-700 dark:text-neutral-300");
  return (
    <div
      className={cn(
        GRID,
        "min-h-10 border-t bg-neutral-50 text-[13px] dark:bg-neutral-900"
      )}
    >
      <span className="truncate pl-8 font-mono text-neutral-700 dark:text-neutral-300">
        {instance.name}
      </span>
      <span className="flex items-center gap-1.5 text-neutral-700 dark:text-neutral-300">
        <span
          aria-hidden
          className={cn(
            "size-[7px] shrink-0 rounded-full",
            instanceDotClass(instance)
          )}
        />
        {instanceStatusLabel(instance.status)}
      </span>
      <span
        className="min-w-0 truncate text-muted-foreground"
        title={version ?? undefined}
      >
        {version ?? "—"}
      </span>
      <span className="text-muted-foreground">{instance.restarts}</span>
      <span className="text-muted-foreground">
        {formatStarted(instance.startedAt)}
      </span>
      <div className="flex justify-end gap-0.5">
        <Button className={plain} onClick={onLogs} variant="ghost">
          日志
        </Button>
        <Button className={plain} onClick={onDescribe} variant="ghost">
          详情
        </Button>
        <span aria-hidden className="w-[34px]" />
      </div>
    </div>
  );
}

function Notice({ children }: { children: string }) {
  return (
    <div className="rounded-[10px] border border-dashed px-6 py-12 text-center text-muted-foreground text-sm">
      {children}
    </div>
  );
}

/** 读一个实例的详情（kubectl describe 的输出）；describing 为 null 时不读 */
function useInstanceDetail(ref: TargetRef, describing: string | null): string {
  const [output, setOutput] = useState("加载中…");
  const { appId, environmentId, profile } = ref;
  useEffect(() => {
    if (!describing) {
      return;
    }
    let stopped = false;
    setOutput("加载中…");
    describeInstanceAction({
      appId,
      environmentId,
      profile,
      instance: describing,
    }).then((result) => {
      if (!stopped) {
        setOutput(
          result.success
            ? result.data || "（没有输出）"
            : `读取失败：${result.error.message}`
        );
      }
    });
    return () => {
      stopped = true;
    };
  }, [appId, environmentId, profile, describing]);
  return output;
}

const keyOf = (workload: Workload) => `${workload.kind}/${workload.name}`;

export function ServicesPanel({ app, deployed, onLogs }: ServicesPanelProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const workloads = app.live?.workloads ?? [];
  const first = workloads[0];
  const [open, setOpen] = useState<Record<string, boolean>>(
    first ? { [keyOf(first)]: true } : {}
  );
  const [scaling, setScaling] = useState<Workload | null>(null);
  const [describing, setDescribing] = useState<string | null>(null);
  const ref: TargetRef = {
    appId: app.key,
    environmentId: app.environmentId,
    profile: APP_PROFILE,
  };
  const detail = useInstanceDetail(ref, describing);

  const run = (service: string, command: ServiceCommand, done: string) =>
    startTransition(async () => {
      const result = await serviceAction({
        ...ref,
        service,
        ...command,
      } as ServiceActionInput);
      if (result.success) {
        toast.success(`${service}：${done}`);
        setScaling(null);
        router.refresh();
      } else {
        toast.error(result.error.message);
      }
    });

  if (!deployed) {
    return (
      <Notice>这个应用现在没有部署。到「版本」里选一个 chart 版本部署。</Notice>
    );
  }
  if (!app.live) {
    return (
      <Notice>{app.statusNote ?? "应用状态尚未上报，正在重新查询。"}</Notice>
    );
  }
  if (workloads.length === 0) {
    return <Notice>集群里没有这个应用的服务。</Notice>;
  }

  return (
    <div>
      <section className="overflow-x-auto rounded-[10px] border">
        <div className="min-w-[1100px]">
          <div
            className={cn(
              GRID,
              "h-10 font-medium text-[13px] text-muted-foreground"
            )}
          >
            <span>服务</span>
            <span>状态</span>
            <span>版本</span>
            <span>重启</span>
            <span>启动时间</span>
            <span className="text-right">操作</span>
          </div>
          {workloads.map((workload) => {
            const key = keyOf(workload);
            const expanded = open[key] ?? false;
            return (
              <div key={key}>
                <ServiceRow
                  disabled={pending}
                  onCommand={(command, done) =>
                    run(workload.name, command, done)
                  }
                  onLogs={() => onLogs(workload.name)}
                  onScale={() => setScaling(workload)}
                  onToggle={() =>
                    setOpen((current) => ({ ...current, [key]: !expanded }))
                  }
                  open={expanded}
                  version={app.chartVersion}
                  workload={workload}
                />
                {expanded && workload.instances.length === 0 && (
                  <div className="border-t bg-neutral-50 py-2.5 pr-4 pl-12 text-[13px] text-muted-foreground dark:bg-neutral-900">
                    没有运行中的实例
                  </div>
                )}
                {expanded &&
                  workload.instances.map((instance) => (
                    <InstanceRow
                      instance={instance}
                      key={instance.name}
                      onDescribe={() => setDescribing(instance.name)}
                      onLogs={() => onLogs(workload.name, instance.name)}
                      version={app.chartVersion}
                    />
                  ))}
              </div>
            );
          })}
        </div>
      </section>
      <div className="mt-2 text-muted-foreground text-xs">
        点服务名前的箭头看它的实例。实例的镜像地址、事件在「详情」里。
      </div>

      <ScaleDialog
        busy={pending}
        onClose={() => setScaling(null)}
        onSubmit={(workload, replicas) =>
          run(
            workload.name,
            { action: "scale", replicas },
            `副本数已改成 ${replicas}`
          )
        }
        workload={scaling}
      />
      <OutputDialog
        description={describing ?? ""}
        onClose={() => setDescribing(null)}
        open={describing !== null}
        text={detail}
        title="实例详情"
      />
    </div>
  );
}
