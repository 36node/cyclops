import type { DeploymentTarget } from "@repo/services/deploy";

export type BadgeVariant = "default" | "secondary" | "destructive" | "outline";

/** 一个目标的状态：最近一次操作的结果，加上 agent 上报的工作负载 */
export function describeState(row: DeploymentTarget): {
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
  const ready = row.live.workloads.every(
    (w) => w.kind === "CronJob" || w.ready >= w.desired
  );
  return ready
    ? { label: "运行中", variant: "default" }
    : { label: "未就绪", variant: "outline" };
}
