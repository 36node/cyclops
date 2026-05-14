import { ClusterResourceCard } from "./cluster-resource-card";
import type { ClusterResourceSummary } from "./types";

export function ClusterCpuCard({
  error,
  summary,
}: {
  error?: string;
  summary: ClusterResourceSummary;
}) {
  return (
    <ClusterResourceCard
      error={error}
      format="cpu"
      summary={summary}
      title="集群CPU状态"
    />
  );
}
