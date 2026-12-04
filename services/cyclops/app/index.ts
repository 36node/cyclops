import { env } from "@repo/config";
import {
  type Alert,
  type ClusterScope,
  listAlertsWhere,
  type NodeMetricSeries,
  promQueryRange,
} from "@repo/prometheus";

/**
 * 一个应用（一个 helm release）的监控数据：容器指标和告警。
 *
 * 应用的 Pod 名都以 release 名开头（ADR-0004 的 chart 约束），所以按
 * 「集群 + namespace + Pod 名前缀」限定，不需要 chart 配合打标签。
 */

export type AppMonitoringTarget = {
  clusterId: string;
  namespace: string;
  release: string;
};

export type AppMetricsRange = "1h" | "6h" | "24h" | "7d";

export type AppMetrics = {
  /** 每个 Pod 的 CPU 用量（核） */
  cpu: NodeMetricSeries[];
  /** 每个 Pod 的内存用量（字节，working set） */
  memory: NodeMetricSeries[];
  /** 每个 Pod 在每个时间段里的容器重启次数 */
  restarts: NodeMetricSeries[];
  /** 全部 Pod 合计的网络流量（字节/秒）：接收、发送两条线 */
  network: NodeMetricSeries[];
  /** 有查询失败时的说明 */
  error?: string;
};

const RANGES: Record<AppMetricsRange, { durationMs: number; step: string }> = {
  "1h": { durationMs: 60 * 60 * 1000, step: "30s" },
  "6h": { durationMs: 6 * 60 * 60 * 1000, step: "2m" },
  "24h": { durationMs: 24 * 60 * 60 * 1000, step: "5m" },
  "7d": { durationMs: 7 * 24 * 60 * 60 * 1000, step: "30m" },
};

// 拼进 PromQL 的值只允许 K8s 名字的字符
const K8S_NAME_PATTERN = /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/;

export class AppMonitoringError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AppMonitoringError";
  }
}

function selector(target: AppMonitoringTarget): string {
  if (
    !(
      K8S_NAME_PATTERN.test(target.namespace) &&
      K8S_NAME_PATTERN.test(target.release)
    )
  ) {
    throw new AppMonitoringError("namespace 或 release 名不合法");
  }
  return `namespace="${target.namespace}",pod=~"${target.release}-.*"`;
}

function scopeOf(clusterId: string): ClusterScope {
  return { id: clusterId, local: clusterId === env.CYCLOPS_LOCAL_CLUSTER_ID };
}

async function series(
  query: string,
  target: AppMonitoringTarget,
  range: AppMetricsRange,
  labelOf: (metric: Record<string, string | undefined>) => string
): Promise<NodeMetricSeries[]> {
  const config = RANGES[range];
  const end = new Date();
  const data = await promQueryRange({
    cluster: scopeOf(target.clusterId),
    start: new Date(end.getTime() - config.durationMs),
    end,
    step: config.step,
    query,
  });
  if (data.resultType !== "matrix") {
    return [];
  }
  return data.result
    .map((item) => ({
      label: labelOf(item.metric),
      points: item.values.map(([t, v]) => ({ t: t * 1000, v: Number(v) })),
    }))
    .sort((left, right) => left.label.localeCompare(right.label));
}

export async function getAppMetrics(
  target: AppMonitoringTarget,
  range: AppMetricsRange = "1h"
): Promise<AppMetrics> {
  const match = selector(target);
  const step = RANGES[range].step;
  const byPod = (metric: Record<string, string | undefined>) =>
    metric.pod ?? "";
  const results = await Promise.allSettled([
    series(
      `sum by (pod) (rate(container_cpu_usage_seconds_total{${match},container!=""}[5m]))`,
      target,
      range,
      byPod
    ),
    series(
      `sum by (pod) (container_memory_working_set_bytes{${match},container!=""})`,
      target,
      range,
      byPod
    ),
    // 没有 kube-state-metrics 时也能算：容器启动时间每变一次就是重启了一次
    series(
      `sum by (pod) (changes(container_start_time_seconds{${match},container!=""}[${step}]))`,
      target,
      range,
      byPod
    ),
    series(
      `sum(rate(container_network_receive_bytes_total{${match}}[5m]))`,
      target,
      range,
      () => "接收"
    ),
    series(
      `sum(rate(container_network_transmit_bytes_total{${match}}[5m]))`,
      target,
      range,
      () => "发送"
    ),
  ]);
  const [cpu, memory, restarts, received, sent] = results.map((result) =>
    result.status === "fulfilled" ? result.value : []
  );
  const failed = results.find((result) => result.status === "rejected");
  return {
    cpu: cpu ?? [],
    memory: memory ?? [],
    restarts: restarts ?? [],
    network: [...(received ?? []), ...(sent ?? [])],
    ...(failed?.status === "rejected" && {
      error:
        failed.reason instanceof Error ? failed.reason.message : "数据加载失败",
    }),
  };
}

/** 和这个应用有关的告警：告警的 namespace 是它的 namespace，并且 Pod（有的话）是它的 */
export function listAppAlerts(target: AppMonitoringTarget): Promise<Alert[]> {
  selector(target);
  const prefix = `${target.release}-`;
  return listAlertsWhere((labels) => {
    if (labels.namespace !== target.namespace) {
      return false;
    }
    const pod = labels.pod;
    const workload =
      labels.deployment ?? labels.statefulset ?? labels.job_name ?? "";
    if (pod) {
      return pod.startsWith(prefix);
    }
    return workload ? workload.startsWith(prefix) : false;
  }, scopeOf(target.clusterId));
}
