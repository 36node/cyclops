import type { AppOperation, AppStatus } from "@repo/services/deploy";

type BadgeVariant = "default" | "secondary" | "destructive" | "outline";
/** 设计稿里标签的四种颜色：绿、红、黄、灰（见 components/design/tag.tsx） */
type Tone = "ok" | "bad" | "warn" | "neutral";

export const APP_STATUS: Record<
  AppStatus,
  { label: string; variant: BadgeVariant; tone: Tone; problem: boolean }
> = {
  running: { label: "运行中", variant: "default", tone: "ok", problem: false },
  deploying: {
    label: "部署中",
    variant: "outline",
    tone: "warn",
    problem: false,
  },
  "not-ready": {
    label: "未就绪",
    variant: "destructive",
    tone: "bad",
    problem: true,
  },
  failed: {
    label: "部署失败",
    variant: "destructive",
    tone: "bad",
    problem: true,
  },
  "not-deployed": {
    label: "未部署",
    variant: "secondary",
    tone: "neutral",
    problem: false,
  },
  uninstalled: {
    label: "已卸载",
    variant: "secondary",
    tone: "neutral",
    problem: false,
  },
  unknown: {
    label: "状态未知",
    variant: "outline",
    tone: "warn",
    problem: true,
  },
};

/**
 * 状态的文字。「部署失败」只在最近一次操作是部署时成立，卸载没成功要写成「卸载失败」。
 */
export function appStatusLabel(app: {
  deleting?: boolean;
  deletionError?: string | null;
  status: AppStatus;
  lastOperation: AppOperation | null;
}): string {
  if (app.deleting) {
    return app.deletionError ? "清理失败" : "正在删除";
  }
  if (app.status === "failed" && app.lastOperation?.action === "uninstall") {
    return "卸载失败";
  }
  return APP_STATUS[app.status].label;
}

export const OPERATION_STATUS: Record<
  AppOperation["status"],
  { label: string; variant: BadgeVariant; tone: Tone }
> = {
  pending: { label: "进行中", variant: "outline", tone: "warn" },
  succeeded: { label: "成功", variant: "default", tone: "ok" },
  failed: { label: "失败", variant: "destructive", tone: "bad" },
  timeout: { label: "超时", variant: "destructive", tone: "bad" },
};

export function formatTime(value: string | null | undefined): string {
  if (!value) {
    return "—";
  }
  const date = new Date(value);
  const time = date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const days = Math.round(
    (startOfDay(new Date()) - startOfDay(date)) / 86_400_000
  );
  if (days === 0) {
    return `今天 ${time}`;
  }
  if (days === 1) {
    return `昨天 ${time}`;
  }
  return `${date.getMonth() + 1}/${date.getDate()} ${time}`;
}

function startOfDay(date: Date): number {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  ).getTime();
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
