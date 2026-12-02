import { promQuery } from "./client";
import type { ClusterScope } from "./scope";

export type NodeInfo = {
  internalIp: string;
  node: string;
};

function instanceToIp(instance: string | undefined) {
  return instance?.split(":")[0] ?? "";
}

const IP_PATTERN = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * 没有 kube-state-metrics 的集群（经网关上报的集群只采集 node-exporter 和 cAdvisor）
 * 没有 kube_node_info，用 node-exporter 的 node_uname_info 列出机器。
 *
 * 名字：instance 不是 IP 时就是采集端给的节点名（Alloy 把它设成节点名），直接用；
 * 是 IP 时用 nodename（主机名）。internalIp 在这里只是 instance 去掉端口，用来和别的指标对上。
 */
export async function listExporterNodeInfo(
  cluster?: ClusterScope
): Promise<NodeInfo[]> {
  const data = await promQuery("node_uname_info", cluster);
  if (data.resultType !== "vector") {
    return [];
  }
  const nodes = new Map<string, NodeInfo>();
  for (const result of data.result) {
    const host = instanceToIp(result.metric.instance);
    if (host) {
      nodes.set(host, {
        internalIp: host,
        node: IP_PATTERN.test(host) ? (result.metric.nodename ?? host) : host,
      });
    }
  }
  return [...nodes.values()];
}

/** 节点名和 IP：有 kube-state-metrics 时用它的，没有时退回 node-exporter */
export async function listPrometheusNodeInfo(
  cluster?: ClusterScope
): Promise<NodeInfo[]> {
  const data = await promQuery("kube_node_info", cluster);
  const nodes =
    data.resultType === "vector"
      ? data.result
          .map((result) => ({
            internalIp: result.metric.internal_ip,
            node: result.metric.node,
          }))
          .filter(
            (item): item is NodeInfo =>
              typeof item.internalIp === "string" &&
              typeof item.node === "string"
          )
      : [];
  return nodes.length > 0 ? nodes : listExporterNodeInfo(cluster);
}

export async function getNodeNameByInstanceIp(cluster?: ClusterScope) {
  const nodes = await listPrometheusNodeInfo(cluster);
  return new Map(nodes.map((node) => [node.internalIp, node.node]));
}

export function getNodeNameFromInstance(
  instance: string | undefined,
  nodeNameByIp: Map<string, string>
) {
  const ip = instanceToIp(instance);
  return nodeNameByIp.get(ip) ?? ip;
}
