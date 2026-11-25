import { BookOpenIcon, CctvIcon, RocketIcon, WrenchIcon } from "lucide-react";

import { env } from "@/env";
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
    title: "部署",
    icon: <RocketIcon />,
    children: [
      { title: "应用", href: "/deploy/apps" },
      { title: "环境与接入", href: "/deploy/environments" },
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
];

export async function getRoutes(): Promise<RouteItem[]> {
  const showTools = await checkMessageStreams();

  return staticRoutes.filter((route) => {
    if (route.title === "部署") {
      return env.CYCLOPS_DEPLOY_ENABLED === "true";
    }
    if (route.title === "工具") {
      return showTools;
    }
    return true;
  });
}
