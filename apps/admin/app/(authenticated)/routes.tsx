import {
  type AppSummary,
  listApps,
  listEnvironments,
  type Viewer,
} from "@repo/services/deploy";
import {
  KeyRoundIcon,
  LayoutGridIcon,
  ServerIcon,
  TicketIcon,
} from "lucide-react";

import { RegisterClusterButton } from "@/features/clusters";
import type { RouteItem } from "@/types/route";

export { findBreadcrumb } from "./breadcrumb";

const APP_STATUS: Record<
  AppSummary["status"],
  { status: NonNullable<RouteItem["status"]>; text: string }
> = {
  running: { status: "ok", text: "运行中" },
  deploying: { status: "off", text: "部署中" },
  "not-ready": { status: "bad", text: "未就绪" },
  failed: { status: "bad", text: "部署失败" },
  "not-deployed": { status: "off", text: "未部署" },
  uninstalled: { status: "off", text: "已卸载" },
  unknown: { status: "off", text: "状态未知" },
};

const CLUSTER_PREFIX = /^k8s-/;

/** 菜单按角色给：管理员多一组「集群监控」（设计稿的两种菜单） */
export async function getRoutes(viewer: Viewer): Promise<RouteItem[]> {
  const [environments, apps] = await Promise.all([
    viewer.isAdmin ? listEnvironments() : Promise.resolve([]),
    listApps(viewer),
  ]);

  const routes: RouteItem[] = [];
  if (viewer.isAdmin) {
    const active = environments.filter((environment) => !environment.revoked);
    routes.push({
      title: "集群监控",
      icon: <ServerIcon />,
      href: "/clusters",
      sidebarHref:
        active.length === 1 ? `/clusters/${active[0].id}` : undefined,
      action: <RegisterClusterButton sidebar />,
      children: active.map((environment) => ({
        title: environment.id,
        href: `/clusters/${environment.id}`,
        status: environment.online ? ("ok" as const) : ("bad" as const),
        statusText: environment.online ? "agent 在线" : "agent 离线",
      })),
    });
  }
  routes.push(
    {
      title: "应用管理",
      icon: <LayoutGridIcon />,
      href: "/apps",
      children: apps.map((app) => ({
        title: app.name,
        href: `/apps/${app.id}`,
        status: APP_STATUS[app.status].status,
        statusText: APP_STATUS[app.status].text,
        note: app.environmentId.replace(CLUSTER_PREFIX, ""),
      })),
    },
    { title: "仓库凭证", icon: <KeyRoundIcon />, href: "/secrets" },
    { title: "访问令牌", icon: <TicketIcon />, href: "/tokens" }
  );
  return routes;
}
