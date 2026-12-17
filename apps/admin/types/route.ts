import type { ReactNode } from "react";

export type RouteItem = {
  title: string;
  icon?: ReactNode;
  href?: string;
  children?: RouteItem[];
  /** 侧栏分组标题不跳转，保留 href 用于面包屑和路由匹配。 */
  nonInteractive?: boolean;
  /** 分组标题右侧的独立操作。 */
  action?: ReactNode;
  /**
   * 详情页 URL 前缀列表，用于面包屑匹配
   * 如 ["/applications/"] 匹配 "/applications/example" 等详情页路径
   */
  detailPrefixes?: string[];
  /** 集群和应用的状态点 */
  status?: "ok" | "warn" | "bad" | "off";
  /** 状态点的文字说明（给读屏和悬停提示用） */
  statusText?: string;
  /** 名字后面的小字，如应用所在的集群 */
  note?: string;
};
