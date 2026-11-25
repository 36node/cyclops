"use client";

import type {
  DeploymentDetail,
  DeploymentSummary,
} from "@repo/services/deploy";
import { Badge, Button } from "@repo/ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/shadcn/table";
import { useEffect, useState } from "react";

import { getDeploymentAction } from "@/features/deploy/action";
import { OutputDialog } from "./output-dialog";

const STATUS: Record<
  DeploymentSummary["status"],
  { label: string; variant: "default" | "outline" | "destructive" }
> = {
  pending: { label: "进行中", variant: "outline" },
  succeeded: { label: "成功", variant: "default" },
  failed: { label: "失败", variant: "destructive" },
  timeout: { label: "超时", variant: "destructive" },
};

export function HistoryTable({ history }: { history: DeploymentSummary[] }) {
  const [logsOf, setLogsOf] = useState<string | null>(null);
  const [detail, setDetail] = useState<DeploymentDetail | null>(null);

  useEffect(() => {
    if (!logsOf) {
      setDetail(null);
      return;
    }
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
      const result = await getDeploymentAction(logsOf);
      if (stopped || !result.success) {
        return;
      }
      setDetail(result.data);
      if (result.data.status === "pending") {
        timer = setTimeout(load, 1500);
      }
    };
    load();

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [logsOf]);

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>时间</TableHead>
            <TableHead>操作</TableHead>
            <TableHead>版本</TableHead>
            <TableHead>结果</TableHead>
            <TableHead>操作人</TableHead>
            <TableHead className="text-right">执行日志</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {history.map((item) => (
            <TableRow key={item.id}>
              <TableCell className="text-xs">
                {new Date(item.createdAt).toLocaleString("zh-CN")}
              </TableCell>
              <TableCell>
                {item.action === "deploy" ? "部署" : "卸载"}
              </TableCell>
              <TableCell>{item.version}</TableCell>
              <TableCell>
                <Badge variant={STATUS[item.status].variant}>
                  {STATUS[item.status].label}
                </Badge>
                {item.error && (
                  <span className="ml-2 text-destructive text-xs">
                    {item.error}
                  </span>
                )}
              </TableCell>
              <TableCell className="text-xs">{item.operator}</TableCell>
              <TableCell className="text-right">
                <Button
                  onClick={() => setLogsOf(item.id)}
                  size="sm"
                  variant="ghost"
                >
                  查看
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <OutputDialog
        description={
          detail
            ? `${detail.action} ${detail.appId}@${detail.version}：${detail.status}`
            : "加载中…"
        }
        onClose={() => setLogsOf(null)}
        open={!!logsOf}
        text={
          (detail?.logs.join("\n") || "（没有输出）") +
          (detail?.error ? `\n\n错误：${detail.error}` : "")
        }
        title="执行日志"
      />
    </>
  );
}
