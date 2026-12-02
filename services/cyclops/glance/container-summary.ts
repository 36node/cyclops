import { type ClusterScope, promScalar } from "@repo/prometheus";

import type { ContainerSummary } from "./types";

// 在 Kubernetes 集群下，"容器状态"卡片实际按 Pod phase 维度做统计，比容器级
// 指标更贴近用户真实关心的业务含义：
// - "运行成功" 主要用于反映 Job / CronJob 跑完一次的次数。容器级
//   `kube_pod_container_status_terminated && reason="Completed"` 会把 init
//    容器、sidecar 退出等也算进来，与业务语义不符。
// - "失败" 直接用 `phase="Failed"` 反映 Pod 整体失败（典型场景：CronJob 失败
//    历史 / 直接失败的 Pod）。CrashLoopBackOff 这类持续报错虽然 Pod 仍在
//    Running phase 不计入此处，但会通过告警卡 + Grafana 告警露出。
// - 长期 Pending 的 Pod（如 minio 等待 PV）不会被算作 running，需要排查。
//
// UI 文案保留"容器状态 / 失败 / 运行中 / 运行成功"以兼容非 K8s 集群（VM /
// 裸机部署）的语义；K8s 下 service 层简化为 Pod phase 统计。
const POD_PHASE_FAILED_QUERY =
  'sum(kube_pod_status_phase{phase="Failed"} == 1)';
const POD_PHASE_RUNNING_QUERY =
  'sum(kube_pod_status_phase{phase="Running"} == 1)';
const POD_PHASE_SUCCEEDED_QUERY =
  'sum(kube_pod_status_phase{phase="Succeeded"} == 1)';

function count(value: number | null) {
  return Math.max(0, Math.round(value ?? 0));
}

export async function getContainerSummary(
  cluster?: ClusterScope
): Promise<ContainerSummary> {
  const [failed, running, succeeded] = await Promise.all([
    promScalar(POD_PHASE_FAILED_QUERY, cluster),
    promScalar(POD_PHASE_RUNNING_QUERY, cluster),
    promScalar(POD_PHASE_SUCCEEDED_QUERY, cluster),
  ]);

  return {
    failed: count(failed),
    running: count(running),
    succeeded: count(succeeded),
  };
}
