export type CephStorageNodeStatus = "NORMAL" | "WARNING" | "ERROR";

export type CephStorageNode = {
  capacityBytes: number;
  name: string;
  status: CephStorageNodeStatus;
  usedBytes: number;
};
