import type { MonitoringView } from "@repo/services/cyclops";

/**
 * 经网关上报的集群只采集机器指标和容器指标，没有 K8s 对象的状态（kube-state-metrics）。
 * 选中这样的集群时说明哪些数据看不到，免得把 0 当成真的。
 */
export function ClusterNote({
  view,
  children,
}: {
  view: MonitoringView;
  children: React.ReactNode;
}) {
  if (view.mode !== "cluster" || view.cluster.local) {
    return null;
  }
  return (
    <div className="rounded-md border bg-muted/40 px-4 py-3 text-muted-foreground text-sm">
      集群 <span className="font-mono">{view.cluster.id}</span>：{children}
    </div>
  );
}
