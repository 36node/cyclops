import { promScalar } from "@repo/prometheus";

import type { ClusterResourceSummary } from "./types";

const CLUSTER_MEMORY_USAGE_QUERY =
  "sum(node_memory_MemTotal_bytes - node_memory_MemAvailable_bytes)";

const CLUSTER_MEMORY_REQUESTS_QUERY = `
sum(
  kube_pod_container_resource_requests{resource="memory"}
  * on (namespace, pod) group_left()
    (kube_pod_status_phase{phase="Running"} == 1)
)
`.trim();

const CLUSTER_MEMORY_LIMITS_QUERY = `
sum(
  kube_pod_container_resource_limits{resource="memory"}
  * on (namespace, pod) group_left()
    (kube_pod_status_phase{phase="Running"} == 1)
)
`.trim();

const CLUSTER_MEMORY_ALLOCATABLE_QUERY =
  'sum(kube_node_status_allocatable{resource="memory"})';

// 总内存字节数 = 各节点 node-exporter 暴露的 MemTotal 之和
const CLUSTER_MEMORY_CAPACITY_QUERY = "sum(node_memory_MemTotal_bytes)";

function value(numberValue: number | null) {
  return Math.max(0, numberValue ?? 0);
}

export async function getClusterMemorySummary(): Promise<ClusterResourceSummary> {
  const [usage, requests, limits, allocatable, capacity] = await Promise.all([
    promScalar(CLUSTER_MEMORY_USAGE_QUERY),
    promScalar(CLUSTER_MEMORY_REQUESTS_QUERY),
    promScalar(CLUSTER_MEMORY_LIMITS_QUERY),
    promScalar(CLUSTER_MEMORY_ALLOCATABLE_QUERY),
    promScalar(CLUSTER_MEMORY_CAPACITY_QUERY),
  ]);

  return {
    allocatable: value(allocatable),
    capacity: value(capacity),
    limits: value(limits),
    requests: value(requests),
    usage: value(usage),
  };
}
