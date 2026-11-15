import { type PrometheusVectorResult, promQuery } from "@repo/prometheus";

import type { CephStorageNode, CephStorageNodeStatus } from "./types";

// rook-ceph 同一个 OSD 指标会被 mgr 和 ceph-exporter 各抓一次；这里统一只取
// mgr 的权威序列，避免容量按 hostname 聚合时翻倍。
const CEPH_OSD_JOB_FILTER = 'job="rook-ceph-mgr"';

type StorageNodeAccumulator = {
  capacityBytes: number;
  status: CephStorageNodeStatus;
  usedBytes: number;
};

const STATUS_PRIORITY = {
  ERROR: 2,
  NORMAL: 0,
  WARNING: 1,
} satisfies Record<CephStorageNodeStatus, number>;

function sampleNumber(result: PrometheusVectorResult) {
  return Number(result.value[1]);
}

function daemonFromMetric(result: PrometheusVectorResult) {
  return result.metric.ceph_daemon ?? "";
}

function hostnameFromMetric(result: PrometheusVectorResult) {
  return result.metric.hostname ?? "";
}

function worseStatus(
  left: CephStorageNodeStatus,
  right: CephStorageNodeStatus
): CephStorageNodeStatus {
  return STATUS_PRIORITY[right] > STATUS_PRIORITY[left] ? right : left;
}

function statusFromOsdSample(
  up: number | undefined,
  inCluster: number | undefined
): CephStorageNodeStatus {
  if (up !== 1) {
    return "ERROR";
  }
  if (inCluster !== 1) {
    return "WARNING";
  }
  return "NORMAL";
}

async function queryVector(query: string) {
  const data = await promQuery(query);
  return data.resultType === "vector" ? data.result : [];
}

function buildValueByDaemon(results: PrometheusVectorResult[]) {
  return new Map(
    results
      .map(
        (result) => [daemonFromMetric(result), sampleNumber(result)] as const
      )
      .filter(([daemon, value]) => daemon && Number.isFinite(value))
  );
}

function buildHostnameByDaemon(results: PrometheusVectorResult[]) {
  const hostnameByDaemon = new Map<string, string>();
  for (const result of results) {
    const daemon = daemonFromMetric(result);
    const hostname = hostnameFromMetric(result);
    if (daemon && hostname) {
      hostnameByDaemon.set(daemon, hostname);
    }
  }
  return hostnameByDaemon;
}

function ensureNode(
  nodesByName: Map<string, StorageNodeAccumulator>,
  name: string
) {
  const existing = nodesByName.get(name);
  if (existing) {
    return existing;
  }

  const next: StorageNodeAccumulator = {
    capacityBytes: 0,
    status: "NORMAL",
    usedBytes: 0,
  };
  nodesByName.set(name, next);
  return next;
}

export async function listCephStorageNodes(): Promise<CephStorageNode[]> {
  const [metadata, upResults, inResults, capacityResults, usedResults] =
    await Promise.all([
      queryVector("ceph_osd_metadata"),
      queryVector(`ceph_osd_up{${CEPH_OSD_JOB_FILTER}}`),
      queryVector(`ceph_osd_in{${CEPH_OSD_JOB_FILTER}}`),
      queryVector(`ceph_osd_stat_bytes{${CEPH_OSD_JOB_FILTER}}`),
      queryVector(`ceph_osd_stat_bytes_used{${CEPH_OSD_JOB_FILTER}}`),
    ]);

  const hostnameByDaemon = buildHostnameByDaemon(metadata);
  const upByDaemon = buildValueByDaemon(upResults);
  const inByDaemon = buildValueByDaemon(inResults);
  const nodesByName = new Map<string, StorageNodeAccumulator>();

  for (const result of capacityResults) {
    const daemon = daemonFromMetric(result);
    const name = hostnameByDaemon.get(daemon);
    const capacityBytes = sampleNumber(result);
    if (!(name && Number.isFinite(capacityBytes) && capacityBytes > 0)) {
      continue;
    }

    const node = ensureNode(nodesByName, name);
    node.capacityBytes += capacityBytes;
  }

  for (const result of usedResults) {
    const daemon = daemonFromMetric(result);
    const name = hostnameByDaemon.get(daemon);
    const usedBytes = sampleNumber(result);
    if (!(name && Number.isFinite(usedBytes) && usedBytes >= 0)) {
      continue;
    }

    const node = ensureNode(nodesByName, name);
    node.usedBytes += usedBytes;
  }

  const daemons = new Set([...upByDaemon.keys(), ...inByDaemon.keys()]);
  for (const daemon of daemons) {
    const name = hostnameByDaemon.get(daemon);
    if (!name) {
      continue;
    }

    const node = ensureNode(nodesByName, name);
    node.status = worseStatus(
      node.status,
      statusFromOsdSample(upByDaemon.get(daemon), inByDaemon.get(daemon))
    );
  }

  return [...nodesByName.entries()]
    .map(([name, node]) => ({
      capacityBytes: Math.max(0, node.capacityBytes),
      name,
      status: node.status,
      // used 不应超过 capacity；rook-ceph 极端场景下可能因抓取抖动短暂越界，做一次 clamp
      usedBytes: Math.min(
        Math.max(0, node.capacityBytes),
        Math.max(0, node.usedBytes)
      ),
    }))
    .sort((left, right) => left.name.localeCompare(right.name));
}
