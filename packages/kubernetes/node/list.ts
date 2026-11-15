import type { PrometheusVectorResult } from "@repo/prometheus";
import { promQuery } from "@repo/prometheus";

import type { KubernetesNode, NodeStatus } from "./types";

type NodeBase = {
  internalIp: string;
  name: string;
};

type DiskCandidate = {
  availBytes: number;
  mountpoint: string;
  sizeBytes: number;
};

const DISK_QUERY_FILTER = 'fstype=~"ext4|xfs|btrfs|zfs",mountpoint!~"^/run.*"';

function sampleNumber(result: PrometheusVectorResult) {
  return Number(result.value[1]);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function instanceToIp(instance: string | undefined) {
  return instance?.split(":")[0] ?? "";
}

function statusFromReadyMetric(status: string | undefined): NodeStatus {
  const normalized = status?.toLowerCase();
  if (normalized === "true") {
    return "RUNNING";
  }
  if (normalized === "false") {
    return "NOT_READY";
  }
  return "UNKNOWN";
}

function selectDiskCandidate(candidates: DiskCandidate[]) {
  const root = candidates.find((candidate) => candidate.mountpoint === "/");
  if (root) {
    return root;
  }
  return [...candidates].sort(
    (left, right) => right.sizeBytes - left.sizeBytes
  )[0];
}

async function queryVector(query: string) {
  const data = await promQuery(query);
  return data.resultType === "vector" ? data.result : [];
}

function buildNodeBases(nodeInfo: PrometheusVectorResult[]) {
  return nodeInfo
    .map((result): NodeBase | null => {
      const name = result.metric.node;
      const internalIp = result.metric.internal_ip;
      if (!(name && internalIp)) {
        return null;
      }
      return { internalIp, name };
    })
    .filter((node): node is NodeBase => node !== null);
}

function buildStatusByNode(readyStatus: PrometheusVectorResult[]) {
  return new Map(
    readyStatus
      .filter((result) => result.metric.node)
      .map((result) => [
        result.metric.node as string,
        statusFromReadyMetric(result.metric.status),
      ])
  );
}

function buildNumberByNode(results: PrometheusVectorResult[]) {
  const entries: [string, number][] = results
    .filter((result) => result.metric.node)
    .map((result) => [result.metric.node as string, sampleNumber(result)]);
  return new Map(entries);
}

function buildNumberByIp(results: PrometheusVectorResult[]) {
  const entries: [string, number][] = [];
  for (const result of results) {
    const ip = instanceToIp(result.metric.instance);
    if (ip) {
      entries.push([ip, sampleNumber(result)]);
    }
  }
  return new Map(entries);
}

function buildDiskByIp(
  sizeResults: PrometheusVectorResult[],
  availResults: PrometheusVectorResult[]
) {
  const availByKey = new Map(
    availResults.map((result) => [
      `${result.metric.instance ?? ""}|${result.metric.mountpoint ?? ""}`,
      sampleNumber(result),
    ])
  );
  const candidatesByIp = new Map<string, DiskCandidate[]>();

  for (const result of sizeResults) {
    const instance = result.metric.instance;
    const mountpoint = result.metric.mountpoint;
    if (!(instance && mountpoint)) {
      continue;
    }

    const ip = instanceToIp(instance);
    const sizeBytes = sampleNumber(result);
    const availBytes = availByKey.get(`${instance}|${mountpoint}`);
    if (
      !(
        ip &&
        Number.isFinite(sizeBytes) &&
        typeof availBytes === "number" &&
        Number.isFinite(availBytes)
      )
    ) {
      continue;
    }

    const candidates = candidatesByIp.get(ip) ?? [];
    candidates.push({ availBytes, mountpoint, sizeBytes });
    candidatesByIp.set(ip, candidates);
  }

  return new Map(
    [...candidatesByIp.entries()]
      .map(([ip, candidates]) => [ip, selectDiskCandidate(candidates)] as const)
      .filter((entry): entry is readonly [string, DiskCandidate] => !!entry[1])
  );
}

export async function listNodes(): Promise<KubernetesNode[]> {
  const [nodeInfo, readyStatus, createdAt, bootTime, diskSize, diskAvail] =
    await Promise.all([
      queryVector("kube_node_info"),
      queryVector('kube_node_status_condition{condition="Ready"} == 1'),
      queryVector("kube_node_created"),
      queryVector("node_boot_time_seconds"),
      queryVector(`node_filesystem_size_bytes{${DISK_QUERY_FILTER}}`),
      queryVector(`node_filesystem_avail_bytes{${DISK_QUERY_FILTER}}`),
    ]);

  const statusByNode = buildStatusByNode(readyStatus);
  const createdByNode = buildNumberByNode(createdAt);
  const bootTimeByIp = buildNumberByIp(bootTime);
  const diskByIp = buildDiskByIp(diskSize, diskAvail);
  const nowSeconds = Date.now() / 1000;

  return buildNodeBases(nodeInfo)
    .map((node) => {
      const createdSeconds = createdByNode.get(node.name);
      const bootSeconds = bootTimeByIp.get(node.internalIp);
      const disk = diskByIp.get(node.internalIp);
      const ageDays = isFiniteNumber(createdSeconds)
        ? Math.max(0, Math.floor((nowSeconds - createdSeconds) / 86_400))
        : 0;
      const lastBootAt = isFiniteNumber(bootSeconds)
        ? new Date(bootSeconds * 1000)
        : null;

      return {
        ageDays,
        diskMountpoint: disk?.mountpoint ?? null,
        diskTotalBytes: disk?.sizeBytes ?? 0,
        diskUsedBytes: disk ? Math.max(0, disk.sizeBytes - disk.availBytes) : 0,
        internalIp: node.internalIp,
        lastBootAt,
        name: node.name,
        status: statusByNode.get(node.name) ?? "UNKNOWN",
      };
    })
    .sort((left, right) => left.name.localeCompare(right.name));
}
