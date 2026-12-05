"use client";

import type {
  AppDetail,
  AppOperation,
  DeploymentDetail,
} from "@repo/services/deploy";
import { Badge, Button, Input, toast } from "@repo/ui";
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

import { OutputDialog } from "@/app/(authenticated)/deploy/apps/[appId]/[environmentId]/[profile]/components/output-dialog";
import { formatTime, OPERATION_STATUS } from "@/features/apps";
import { deployAppAction, rollbackAppAction } from "@/features/apps/action";
import { getDeploymentAction } from "@/features/deploy/action";

type VersionsPanelProps = {
  app: AppDetail;
  operations: AppOperation[];
  /** null：还在读 */
  versions: string[] | null;
  busy: boolean;
};

const VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,62}$/;

function versionAction(app: AppDetail, version: string, index: number) {
  if (version === app.chartVersion) {
    return "重新部署";
  }
  return index === 0 ? "升级" : "部署这个版本";
}

export function VersionsPanel({
  app,
  operations,
  versions: loaded,
  busy,
}: VersionsPanelProps) {
  const versions = loaded ?? [];
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [manual, setManual] = useState("");
  const [logsOf, setLogsOf] = useState<string | null>(null);
  const [detail, setDetail] = useState<DeploymentDetail | null>(null);
  const disabled = busy || pending;

  useEffect(() => {
    if (!logsOf) {
      setDetail(null);
      return;
    }
    let stopped = false;
    const load = async () => {
      const result = await getDeploymentAction(logsOf);
      if (!stopped && result.success) {
        setDetail(result.data);
      }
    };
    load();
    const timer = setInterval(load, 2000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [logsOf]);

  const deploy = (chartVersion: string) =>
    startTransition(async () => {
      const result = await deployAppAction({ id: app.id, chartVersion });
      if (result.success) {
        toast.success(`已下发部署 ${chartVersion}`);
        setLogsOf(result.data.id);
        router.refresh();
      } else {
        toast.error(result.error.message);
      }
    });

  const rollback = (operation: AppOperation) =>
    startTransition(async () => {
      const result = await rollbackAppAction({
        id: app.id,
        operationId: operation.id,
      });
      if (result.success) {
        toast.success(`已下发回滚到 ${operation.revision}`);
        setLogsOf(result.data.id);
        router.refresh();
      } else {
        toast.error(result.error.message);
      }
    });

  // 最近一次成功的部署就是现在在跑的，回滚到它没有意义
  const current = operations.find(
    (item) => item.action === "deploy" && item.status === "succeeded"
  );

  return (
    <div className="space-y-6">
      <section className="rounded-lg border">
        <div className="border-b p-5">
          <h2 className="font-semibold">可用版本</h2>
          <p className="mt-1 text-muted-foreground text-sm">
            {loaded === null && "正在经集群读取版本列表…也可以直接填版本号。"}
            {loaded !== null &&
              (versions.length > 0
                ? "从 chart 仓库读到的版本，这个应用可以部署其中任何一个。部署用的是「配置」里当前保存的 values。"
                : "没有读到这个 chart 的版本列表（集群不在线，或者仓库需要的凭证还没在「凭证与 Secrets」里加），直接填要部署的版本号。")}
          </p>
        </div>
        {versions.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>版本</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {versions.map((version, index) => (
                <TableRow key={version}>
                  <TableCell>
                    <span className="font-mono">{version}</span>{" "}
                    {index === 0 && <Badge variant="secondary">最新</Badge>}{" "}
                    {version === app.chartVersion && <Badge>当前</Badge>}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      disabled={disabled}
                      onClick={() => deploy(version)}
                      size="sm"
                      variant="outline"
                    >
                      {versionAction(app, version, index)}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t p-4">
          <Input
            aria-label="chart 版本号"
            className="max-w-56 font-mono"
            onChange={(event) => setManual(event.target.value.trim())}
            placeholder="版本号，如 1.4.2"
            value={manual}
          />
          <Button
            disabled={disabled || !VERSION_PATTERN.test(manual)}
            onClick={() => deploy(manual)}
            variant="outline"
          >
            部署这个版本
          </Button>
        </div>
      </section>

      <section className="rounded-lg border">
        <div className="border-b p-5">
          <h2 className="font-semibold">操作记录</h2>
          <p className="mt-1 text-muted-foreground text-sm">
            每次部署都记下了当时的 chart 版本和 values。回滚会用那一次的版本和
            values 重新部署，并把「配置」里的 values 改回去。
          </p>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>时间</TableHead>
              <TableHead>操作</TableHead>
              <TableHead>版本</TableHead>
              <TableHead>结果</TableHead>
              <TableHead>操作人</TableHead>
              <TableHead className="text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {operations.map((item) => (
              <TableRow key={item.id}>
                <TableCell className="text-sm">
                  {formatTime(item.createdAt)}
                </TableCell>
                <TableCell>
                  {item.action === "deploy" ? "部署" : "卸载"}{" "}
                  <span className="font-mono text-muted-foreground text-xs">
                    {item.action === "deploy" ? item.revision : ""}
                  </span>
                </TableCell>
                <TableCell className="font-mono text-sm">
                  {item.chartVersion ?? "—"}
                </TableCell>
                <TableCell>
                  <Badge variant={OPERATION_STATUS[item.status].variant}>
                    {OPERATION_STATUS[item.status].label}
                  </Badge>
                  {item.error && (
                    <div className="mt-1 max-w-sm whitespace-normal text-destructive text-xs">
                      {item.error}
                    </div>
                  )}
                </TableCell>
                <TableCell className="text-sm">{item.operator}</TableCell>
                <TableCell className="text-right">
                  {item.action === "deploy" &&
                    item.status === "succeeded" &&
                    item.id !== current?.id && (
                      <Button
                        disabled={disabled}
                        onClick={() => rollback(item)}
                        size="sm"
                        variant="outline"
                      >
                        回滚到这次
                      </Button>
                    )}
                  <Button
                    onClick={() => setLogsOf(item.id)}
                    size="sm"
                    variant="ghost"
                  >
                    执行日志
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {operations.length === 0 && (
          <div className="px-6 py-10 text-center text-muted-foreground text-sm">
            还没有操作记录。
          </div>
        )}
      </section>

      <OutputDialog
        description={
          detail
            ? `${detail.action === "deploy" ? "部署" : "卸载"} ${app.name}：${OPERATION_STATUS[detail.status].label}`
            : "加载中…"
        }
        onClose={() => setLogsOf(null)}
        open={!!logsOf}
        text={
          (detail?.logs.join("\n") || "（还没有输出）") +
          (detail?.error ? `\n\n错误：${detail.error}` : "")
        }
        title="执行日志"
      />
    </div>
  );
}
