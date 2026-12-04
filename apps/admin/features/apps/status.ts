import type { AppOperation, AppStatus } from "@repo/services/deploy";

type BadgeVariant = "default" | "secondary" | "destructive" | "outline";

export const APP_STATUS: Record<
  AppStatus,
  { label: string; variant: BadgeVariant; problem: boolean }
> = {
  running: { label: "运行中", variant: "default", problem: false },
  deploying: { label: "部署中", variant: "outline", problem: false },
  "not-ready": { label: "未就绪", variant: "destructive", problem: true },
  failed: { label: "操作失败", variant: "destructive", problem: true },
  "not-deployed": { label: "未部署", variant: "secondary", problem: false },
  uninstalled: { label: "已卸载", variant: "secondary", problem: false },
  unknown: { label: "状态未知", variant: "outline", problem: true },
};

export const OPERATION_STATUS: Record<
  AppOperation["status"],
  { label: string; variant: BadgeVariant }
> = {
  pending: { label: "进行中", variant: "outline" },
  succeeded: { label: "成功", variant: "default" },
  failed: { label: "失败", variant: "destructive" },
  timeout: { label: "超时", variant: "destructive" },
};

export function formatTime(value: string | null | undefined): string {
  if (!value) {
    return "—";
  }
  return new Date(value).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function describeOperation(operation: AppOperation | null): string {
  if (!operation) {
    return "还没有操作";
  }
  const verb = operation.action === "deploy" ? "部署" : "卸载";
  const version =
    operation.action === "deploy" && operation.chartVersion
      ? ` ${operation.chartVersion}`
      : "";
  return `${verb}${version} · ${formatTime(operation.createdAt)}`;
}
