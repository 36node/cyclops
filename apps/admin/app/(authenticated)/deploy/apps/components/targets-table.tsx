"use client";

import type {
  DeploymentDetail,
  DeploymentTarget,
  ReleaseSummary,
} from "@repo/services/deploy";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  toast,
} from "@repo/ui";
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
  createDeploymentAction,
  getDeploymentAction,
} from "@/features/deploy/action";

type BadgeVariant = "default" | "secondary" | "destructive" | "outline";

/** 一行的状态：最近一次操作的结果，加上 agent 上报的工作负载 */
function describeState(row: DeploymentTarget): {
  label: string;
  variant: BadgeVariant;
} {
  const verb = row.action === "deploy" ? "部署" : "卸载";
  if (row.status === "pending") {
    return { label: `${verb}中`, variant: "outline" };
  }
  if (row.status === "failed") {
    return { label: `${verb}失败`, variant: "destructive" };
  }
  if (row.status === "timeout") {
    return { label: `${verb}超时`, variant: "destructive" };
  }
  if (row.action === "uninstall") {
    return { label: "已卸载", variant: "secondary" };
  }
  if (!row.live) {
    return { label: "已部署（状态未知）", variant: "secondary" };
  }
  if (!row.live.installed) {
    return { label: "未安装", variant: "secondary" };
  }
  const ready = row.live.workloads.every((w) => w.ready >= w.desired);
  return ready
    ? { label: "运行中", variant: "default" }
    : { label: "启动中", variant: "outline" };
}

function LogsDialog({
  deploymentId,
  onClose,
}: {
  deploymentId: string | null;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<DeploymentDetail | null>(null);

  useEffect(() => {
    if (!deploymentId) {
      setDetail(null);
      return;
    }
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
      const result = await getDeploymentAction(deploymentId);
      if (stopped) {
        return;
      }
      if (result.success) {
        setDetail(result.data);
        if (result.data.status === "pending") {
          timer = setTimeout(load, 1500);
        }
      }
    };
    load();

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [deploymentId]);

  return (
    <Dialog onOpenChange={(open) => !open && onClose()} open={!!deploymentId}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>执行日志</DialogTitle>
          <DialogDescription>
            {detail
              ? `${detail.action} ${detail.appId}@${detail.version} → ${detail.environmentId}/${detail.profile}：${detail.status}`
              : "加载中…"}
          </DialogDescription>
        </DialogHeader>
        <pre className="max-h-[60vh] overflow-auto rounded-md bg-muted p-3 text-xs">
          {detail?.logs.join("\n") || "（没有输出）"}
          {detail?.error ? `\n\n错误：${detail.error}` : ""}
        </pre>
      </DialogContent>
    </Dialog>
  );
}

type TargetsTableProps = {
  rows: DeploymentTarget[];
  releases: ReleaseSummary[];
};

export function TargetsTable({ rows, releases }: TargetsTableProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [logsOf, setLogsOf] = useState<string | null>(null);

  const latestVersion = (appId: string) =>
    releases.find((release) => release.appId === appId)?.version;

  const run = (row: DeploymentTarget, action: "deploy" | "uninstall") => {
    const version =
      action === "deploy" ? latestVersion(row.appId) : row.version;
    startTransition(async () => {
      const result = await createDeploymentAction({
        appId: row.appId,
        version,
        environmentId: row.environmentId,
        profile: row.profile,
        action,
      });
      if (result.success) {
        toast.success(action === "deploy" ? "已下发部署" : "已下发卸载");
        setLogsOf(result.data.id);
        router.refresh();
      } else {
        toast.error(result.error.message);
      }
    });
  };

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>应用</TableHead>
            <TableHead>环境 / profile</TableHead>
            <TableHead>版本</TableHead>
            <TableHead>状态</TableHead>
            <TableHead>工作负载</TableHead>
            <TableHead>最近操作</TableHead>
            <TableHead className="text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 && (
            <TableRow>
              <TableCell className="text-muted-foreground" colSpan={7}>
                还没有部署记录。先用 cyclops release
                发布版本，再点「部署应用」。
              </TableCell>
            </TableRow>
          )}
          {rows.map((row) => {
            const state = describeState(row);
            const latest = latestVersion(row.appId);
            const upgradable =
              row.action === "deploy" && latest && latest !== row.version;
            return (
              <TableRow
                key={`${row.appId}/${row.environmentId}/${row.profile}`}
              >
                <TableCell className="font-medium">{row.appId}</TableCell>
                <TableCell>
                  {row.environmentId} / {row.profile}
                </TableCell>
                <TableCell>
                  {row.version}
                  {upgradable && (
                    <span className="ml-2 text-muted-foreground text-xs">
                      最新 {latest}
                    </span>
                  )}
                </TableCell>
                <TableCell>
                  <Badge variant={state.variant}>{state.label}</Badge>
                </TableCell>
                <TableCell className="text-xs">
                  {row.live?.workloads.length
                    ? row.live.workloads.map((w) => (
                        <div key={`${w.kind}/${w.name}`}>
                          {w.kind}/{w.name} {w.ready}/{w.desired}
                        </div>
                      ))
                    : "—"}
                </TableCell>
                <TableCell className="text-xs">
                  {new Date(row.createdAt).toLocaleString("zh-CN")}
                  <div className="text-muted-foreground">{row.operator}</div>
                </TableCell>
                <TableCell className="space-x-2 text-right">
                  <Button
                    onClick={() => setLogsOf(row.id)}
                    size="sm"
                    variant="ghost"
                  >
                    日志
                  </Button>
                  <Button
                    disabled={pending || row.status === "pending"}
                    onClick={() => run(row, "deploy")}
                    size="sm"
                    variant="outline"
                  >
                    {upgradable ? "升级到最新" : "重新部署"}
                  </Button>
                  <Button
                    disabled={
                      pending ||
                      row.status === "pending" ||
                      row.action === "uninstall"
                    }
                    onClick={() => run(row, "uninstall")}
                    size="sm"
                    variant="outline"
                  >
                    卸载
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <LogsDialog deploymentId={logsOf} onClose={() => setLogsOf(null)} />
    </>
  );
}
