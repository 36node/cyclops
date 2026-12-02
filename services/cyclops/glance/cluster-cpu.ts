import { type ClusterScope, promScalar } from "@repo/prometheus";

import type { ClusterResourceSummary } from "./types";

// 1 - avg(idle rate) ⇒ fraction of total CPU time spent doing work, summed
// over instances yields total cores in use. Excluding `idle` only would also
// implicitly include `iowait` etc.; this formulation matches node-exporter
// dashboards.
const CLUSTER_CPU_USAGE_QUERY = `
sum(
  1 - avg by (instance) (rate(node_cpu_seconds_total{mode="idle"}[5m]))
)
`.trim();

const CLUSTER_CPU_REQUESTS_QUERY = `
sum(
  kube_pod_container_resource_requests{resource="cpu"}
  * on (namespace, pod) group_left()
    (kube_pod_status_phase{phase="Running"} == 1)
)
`.trim();

const CLUSTER_CPU_LIMITS_QUERY = `
sum(
  kube_pod_container_resource_limits{resource="cpu"}
  * on (namespace, pod) group_left()
    (kube_pod_status_phase{phase="Running"} == 1)
)
`.trim();

const CLUSTER_CPU_ALLOCATABLE_QUERY =
  'sum(kube_node_status_allocatable{resource="cpu"})';

// 总 CPU 核数（逻辑核）= 各节点 node-exporter 暴露的 CPU 核之和
const CLUSTER_CPU_CAPACITY_QUERY =
  'sum(count by (instance) (node_cpu_seconds_total{mode="idle"}))';

function value(numberValue: number | null) {
  return Math.max(0, numberValue ?? 0);
}

export async function getClusterCpuSummary(
  cluster?: ClusterScope
): Promise<ClusterResourceSummary> {
  const [usage, requests, limits, allocatable, capacity] = await Promise.all([
    promScalar(CLUSTER_CPU_USAGE_QUERY, cluster),
    promScalar(CLUSTER_CPU_REQUESTS_QUERY, cluster),
    promScalar(CLUSTER_CPU_LIMITS_QUERY, cluster),
    promScalar(CLUSTER_CPU_ALLOCATABLE_QUERY, cluster),
    promScalar(CLUSTER_CPU_CAPACITY_QUERY, cluster),
  ]);

  return {
    allocatable: value(allocatable),
    capacity: value(capacity),
    limits: value(limits),
    requests: value(requests),
    usage: value(usage),
  };
}
