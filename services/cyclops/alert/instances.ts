import { createHash } from "node:crypto";

import {
  type Alert,
  type ClusterScope,
  listAlertsWhere,
} from "@repo/prometheus";

/**
 * 一条告警实例，带上它说的是哪个对象、属于哪个集群。
 * 对象在这里重新取：除了 Pod 和工作负载，节点上的告警也要有对象。
 */
export type AlertInstance = Omit<Alert, "object"> & {
  /** 告警针对的对象：Pod、节点、工作负载等的名字；标签里看不出来时为 null */
  object: string | null;
  /** 仅 Pod 或工作负载可关联应用，避免把同名前缀的节点等误算成应用。 */
  workload?: string;
  /** 对象所在的 namespace；节点这类不属于 namespace 的对象为 null */
  namespace: string | null;
  /** 实例的 cluster 标签；管理集群自己的告警没有这个标签，为 null */
  cluster: string | null;
};

type Labels = Record<string, string>;

// 从具体到笼统：先看 Pod，再看工作负载、节点，最后才是采集地址
export function alertWorkload(labels: Labels): string | undefined {
  return (
    labels.pod ||
    labels.deployment ||
    labels.statefulset ||
    labels.daemonset ||
    labels.job_name
  );
}

const OBJECT_LABELS = [
  "persistentvolumeclaim",
  "node",
  "nodename",
  "instance",
] as const;

/** 告警实例针对的对象，从它的标签里取 */
export function alertObject(labels: Labels): string | null {
  const workload = alertWorkload(labels);
  if (workload) {
    return workload;
  }
  for (const key of OBJECT_LABELS) {
    const value = labels[key];
    if (value) {
      return value;
    }
  }
  return null;
}

/**
 * 和 @repo/prometheus 给告警实例算 id 的方法一致（它没有导出）：
 * 标签按名字排序后拼起来取 md5。用它把实例和它的标签对上，测试会检查两边一致。
 */
function labelsId(labels: Labels): string {
  const text = Object.entries(labels)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}="${value}"`)
    .join(",");
  return createHash("md5").update(text).digest("hex");
}

/**
 * 告警实例（告警中、判定中的每一条），带对象和集群。
 * cluster 不传时列出全部集群的，传了只列这个集群的。
 */
export async function listAlertInstances(
  cluster?: ClusterScope,
  signal?: AbortSignal
): Promise<AlertInstance[]> {
  const labelsById = new Map<string, Labels>();
  const alerts = await listAlertsWhere(
    (labels) => {
      labelsById.set(labelsId(labels), labels);
      return true;
    },
    cluster,
    signal
  );
  return alerts.map((alert) => {
    const labels = labelsById.get(alert.id) ?? {};
    return {
      ...alert,
      object: alertObject(labels),
      workload: alertWorkload(labels),
      namespace: labels.namespace || null,
      cluster: labels.cluster || null,
    };
  });
}
