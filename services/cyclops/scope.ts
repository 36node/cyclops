import { env } from "@repo/config";
import {
  type ClusterScope,
  listAlertRules,
  promScalar,
} from "@repo/prometheus";

import { getClusterCpuSummary } from "./glance/cluster-cpu";
import { getClusterMemorySummary } from "./glance/cluster-memory";

export type { ClusterScope } from "@repo/prometheus";

/**
 * 界面上的一个集群，都是登记过的。
 * local：它就是 cyclops 查询的这个 Prometheus 所在的集群（CYCLOPS_LOCAL_CLUSTER_ID），
 * 它自己的数据没有 cluster 标签。online 保留 null 是给旧数据留的，现在总有值。
 */
export type MonitoringCluster = ClusterScope & { online: boolean | null };

/** 详情页即使只登记了一个管理集群，也要包含它没有 cluster 标签的数据。 */
export function monitoringCluster(
  { id, online }: { id: string; online: boolean },
  localId: string | undefined = env.CYCLOPS_LOCAL_CLUSTER_ID
): MonitoringCluster {
  return { id, online, local: id === localId };
}

/**
 * 监控页面该怎么查：
 * - single：没有配置 CYCLOPS_LOCAL_CLUSTER_ID，或者登记的只有 Prometheus 所在的这一个集群
 *   （或者一个都没登记）。查询不加集群条件，和多集群之前一样。
 * - all：有多个集群，没有选。每个集群各查各的，再并排显示；不能把多个集群的数据混在一条查询里
 *   （不同集群会有同名的节点、同名的 namespace / Pod）。
 * - cluster：选了一个集群，所有查询都限定在它上面。只登记了一个集群、而它不是 Prometheus
 *   所在的那个时也是这种：Prometheus 里还有所在集群自己的数据（没有 cluster 标签），
 *   不限定就会混进来。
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
  // 只有登记过的集群才出现在界面里。Prometheus 所在的集群没有登记时不列出来，
  // 它的数据也不算到别的集群头上
  const clusters: MonitoringCluster[] = registered
    .map((item) => monitoringCluster(item, localId))
    .sort((left, right) => Number(right.local) - Number(left.local));
  const [only] = clusters;
  if (!only || (clusters.length === 1 && only.local)) {
    return { mode: "single" };
  }
  if (clusters.length === 1) {
    return { mode: "cluster", cluster: only, clusters };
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
