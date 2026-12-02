import { env } from "@repo/config";
import {
  type ClusterScope,
  listAlertRules,
  promScalar,
} from "@repo/prometheus";

import { getClusterCpuSummary } from "./glance/cluster-cpu";
import { getClusterMemorySummary } from "./glance/cluster-memory";

export type { ClusterScope } from "@repo/prometheus";

/** online 为 null：这个集群没有登记（只可能是管理集群），没有 agent 状态 */
export type MonitoringCluster = ClusterScope & { online: boolean | null };

/**
 * 监控页面该怎么查：
 * - single：只有一个集群，或者没有配置管理集群 id。查询不加集群条件，和多集群之前一样。
 * - all：有多个集群，没有选。每个集群各查各的，再并排显示；不能把多个集群的数据混在一条查询里
 *   （不同集群会有同名的节点、同名的 namespace / Pod）。
 * - cluster：选了一个集群，所有查询都限定在它上面。
 */
export type MonitoringView =
  | { mode: "single" }
  | { mode: "all"; clusters: MonitoringCluster[] }
  | {
      mode: "cluster";
      cluster: MonitoringCluster;
      clusters: MonitoringCluster[];
    };

/**
 * registered 是已登记的集群；selected 来自 URL，只有等于某个已知集群的 id 时才会被采用
 * （它之后会拼进 PromQL）。
 */
export function resolveMonitoringView(
  registered: { id: string; online: boolean }[],
  selected?: string,
  localId: string | undefined = env.CYCLOPS_LOCAL_CLUSTER_ID
): MonitoringView {
  if (!localId) {
    return { mode: "single" };
  }
  const clusters: MonitoringCluster[] = [
    {
      id: localId,
      local: true,
      online: registered.find((item) => item.id === localId)?.online ?? null,
    },
    ...registered
      .filter((item) => item.id !== localId)
      .map((item) => ({ id: item.id, local: false, online: item.online })),
  ];
  if (clusters.length < 2) {
    return { mode: "single" };
  }
  const cluster = clusters.find((item) => item.id === selected);
  return cluster
    ? { mode: "cluster", cluster, clusters }
    : { mode: "all", clusters };
}

export type ClusterOverview = {
  cluster: MonitoringCluster;
  /** 上报了机器指标的节点数 */
  nodes: number;
  cpu: { usage: number; capacity: number };
  memory: { usage: number; capacity: number };
  alerts: { alerting: number; pending: number };
  /** 有任何一项没查出来时的说明 */
  error?: string;
};

// 各集群都有 node-exporter，但不一定有 kube-state-metrics，所以按机器指标数节点
const NODE_COUNT_QUERY = "count(count by (instance) (node_uname_info))";

function settled<T>(result: PromiseSettledResult<T>, fallback: T): T {
  return result.status === "fulfilled" ? result.value : fallback;
}

/** 总览页上一个集群的卡片 */
export async function getClusterOverview(
  cluster: MonitoringCluster
): Promise<ClusterOverview> {
  const results = await Promise.allSettled([
    promScalar(NODE_COUNT_QUERY, cluster),
    getClusterCpuSummary(cluster),
    getClusterMemorySummary(cluster),
    listAlertRules(cluster),
  ] as const);
  const [nodes, cpu, memory, rules] = results;
  const failed = results.find((result) => result.status === "rejected");
  const alertRules = settled(rules, []);

  const cpuSummary = settled(cpu, null);
  const memorySummary = settled(memory, null);

  return {
    cluster,
    nodes: Math.round(settled(nodes, null) ?? 0),
    cpu: {
      usage: cpuSummary?.usage ?? 0,
      capacity: cpuSummary?.capacity ?? 0,
    },
    memory: {
      usage: memorySummary?.usage ?? 0,
      capacity: memorySummary?.capacity ?? 0,
    },
    alerts: {
      alerting: alertRules.filter((rule) => rule.status === "ALERTING").length,
      pending: alertRules.filter((rule) => rule.status === "PENDING").length,
    },
    ...(failed?.status === "rejected" && {
      error:
        failed.reason instanceof Error ? failed.reason.message : "数据加载失败",
    }),
  };
}
