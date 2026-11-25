import {
  BookOpenIcon,
  BotIcon,
  CctvIcon,
  RocketIcon,
  SettingsIcon,
  WrenchIcon,
} from "lucide-react";

import { env } from "@/env";
import { listApplications } from "@/features/application";
import { checkMessageStreams } from "@/features/tools";
import type { RouteItem } from "@/types/route";

export { findBreadcrumb } from "./breadcrumb";

const staticRoutes: RouteItem[] = [
  {
    title: "监控",
    icon: <CctvIcon />,
    children: [
      { title: "概览", href: "/monitoring/glance" },
      { title: "警报", href: "/monitoring/alerts" },
      { title: "节点", href: "/monitoring/nodes" },
      { title: "存储", href: "/monitoring/storages" },
    ],
  },
  {
    title: "资源",
    icon: <BookOpenIcon />,
    children: [
      {
        title: "仓库",
        href: "/resources/container-project",
      },
    ],
  },
  {
    title: "应用",
    icon: <BotIcon />,
    detailPrefixes: ["/applications/"],
  },
  {
    title: "部署",
    icon: <RocketIcon />,
    children: [
      { title: "应用部署", href: "/deploy/apps" },
      { title: "环境", href: "/deploy/environments" },
    ],
  },
  {
    title: "工具",
    icon: <WrenchIcon />,
    children: [
      {
        title: "消息",
        href: "/tools/message-stream",
      },
    ],
  },
  {
    title: "设置",
    icon: <SettingsIcon />,
    children: [
      {
        title: "应用设置",
        href: "/settings/applications",
      },
    ],
  },
];

export async function getRoutes(): Promise<RouteItem[]> {
  const applications = await listApplications();
  const showTools = await checkMessageStreams();

  return staticRoutes
    .filter((route) => {
      if (route.title === "应用") {
        return applications.length > 0;
      }
      if (route.title === "部署") {
        return env.CYCLOPS_DEPLOY_ENABLED === "true";
      }
      if (route.title === "工具") {
        return showTools;
      }
      return true;
    })
    .map((route) => {
      if (route.title !== "应用") {
        return route;
      }
      return {
        ...route,
        children: applications.map((application) => ({
          title: application.name,
          href: `/applications/${application.id}`,
        })),
      };
    });
}
