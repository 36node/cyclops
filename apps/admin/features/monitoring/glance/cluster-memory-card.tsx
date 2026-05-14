import { ClusterResourceCard } from "./cluster-resource-card";
import type { ClusterResourceSummary } from "./types";

export function ClusterMemoryCard({
  error,
  summary,
}: {
  error?: string;
  summary: ClusterResourceSummary;
}) {
  return (
    <ClusterResourceCard
      error={error}
      format="bytes"
      summary={summary}
      title="集群内存状态"
    />
  );
}
