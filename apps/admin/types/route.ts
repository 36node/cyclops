import type { ReactNode } from "react";

export type RouteItem = {
  title: string;
  icon?: ReactNode;
  href?: string;
  children?: RouteItem[];
  /** 侧栏可直达唯一子项，面包屑仍然用 href 回到总览。 */
  sidebarHref?: string;
  /** 分组标题右侧的独立操作。 */
  action?: ReactNode;
  /**
   * 详情页 URL 前缀列表，用于面包屑匹配
   * 如 ["/applications/"] 匹配 "/applications/example" 等详情页路径
   */
  detailPrefixes?: string[];
  /** 名字前的状态点：集群的 agent 是否在线、应用是否正常 */
  status?: "ok" | "bad" | "off";
  /** 状态点的文字说明（给读屏和悬停提示用） */
  statusText?: string;
  /** 名字后面的小字，如应用所在的集群 */
  note?: string;
};
