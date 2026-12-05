export const CLUSTER_TABS = [
  ["overview", "概览"],
  ["nodes", "节点"],
  ["storage", "存储"],
  ["alerts", "警报"],
  ["apps", "应用"],
  ["ns", "命名空间"],
  ["access", "接入"],
] as const;

export type ClusterTab = (typeof CLUSTER_TABS)[number][0];

/** URL 里的 tab 参数：不认识的值当作概览 */
export function parseTab(value: string | string[] | undefined): ClusterTab {
  const first = Array.isArray(value) ? value[0] : value;
  return CLUSTER_TABS.find(([id]) => id === first)?.[0] ?? "overview";
}

/** 集群页某个 tab 的地址；概览不带参数 */
export function tabHref(clusterId: string, tab: ClusterTab): string {
  const base = `/clusters/${encodeURIComponent(clusterId)}`;
  return tab === "overview" ? base : `${base}?tab=${tab}`;
}
