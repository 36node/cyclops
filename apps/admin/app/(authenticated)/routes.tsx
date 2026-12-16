import { getAppSidebarStatuses } from "@repo/services/cyclops";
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

import type { RouteItem } from "@/types/route";
import { appRoute } from "./apps/app-route";
import { NewAppShortcut } from "./apps/components/new-app-shortcut";
import { loadSidebarAlerts } from "./sidebar-alerts";

export { findBreadcrumb } from "./breadcrumb";

async function appRoutes(apps: AppSummary[]): Promise<RouteItem[]> {
  if (apps.length === 0) {
    return [];
  }
  const statuses = getAppSidebarStatuses(apps, await loadSidebarAlerts());
  return apps.map((app) => appRoute(app, statuses.get(app.id)));
}

/** 菜单按角色给：管理员多一组「集群监控」（设计稿的两种菜单） */
export async function getRoutes(viewer: Viewer): Promise<RouteItem[]> {
  const [environments, apps] = await Promise.all([
    viewer.isAdmin ? listEnvironments() : Promise.resolve([]),
    listApps(viewer),
  ]);

  const routes: RouteItem[] = [];
  if (viewer.isAdmin) {
    routes.push({
      title: "集群监控",
      icon: <ServerIcon />,
      href: "/clusters",
      children: environments
        .filter((environment) => !environment.revoked)
        .map((environment) => ({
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
      nonInteractive: true,
      action: <NewAppShortcut />,
      children: await appRoutes(apps),
    },
    { title: "仓库凭证", icon: <KeyRoundIcon />, href: "/secrets" },
    { title: "访问令牌", icon: <TicketIcon />, href: "/tokens" }
  );
  return routes;
}
