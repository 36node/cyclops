export type NodeStatus = "RUNNING" | "NOT_READY" | "UNKNOWN";

export type KubernetesNode = {
  ageDays: number;
  diskMountpoint: string | null;
  diskTotalBytes: number;
  diskUsedBytes: number;
  internalIp: string;
  lastBootAt: Date | null;
  name: string;
  status: NodeStatus;
};
