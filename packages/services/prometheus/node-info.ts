import { promQuery } from "./client";

export type NodeInfo = {
  internalIp: string;
  node: string;
};

function instanceToIp(instance: string | undefined) {
  return instance?.split(":")[0] ?? "";
}

export async function listPrometheusNodeInfo() {
  const data = await promQuery("kube_node_info");
  if (data.resultType !== "vector") {
    return [];
  }

  return data.result
    .map((result) => ({
      internalIp: result.metric.internal_ip,
      node: result.metric.node,
    }))
    .filter(
      (item): item is NodeInfo =>
        typeof item.internalIp === "string" && typeof item.node === "string"
    );
}

export async function getNodeNameByInstanceIp() {
  const nodes = await listPrometheusNodeInfo();
  return new Map(nodes.map((node) => [node.internalIp, node.node]));
}

export function getNodeNameFromInstance(
  instance: string | undefined,
  nodeNameByIp: Map<string, string>
) {
  const ip = instanceToIp(instance);
  return nodeNameByIp.get(ip) ?? ip;
}
