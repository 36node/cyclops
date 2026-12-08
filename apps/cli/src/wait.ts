import type { Snapshot } from "@repo/agent-protocol";

import { type ApiConfig, api } from "./api";

export type Deployment = {
  id: string;
  appId: string;
  version: string;
  environmentId: string;
  profile: string;
  action: string;
  status: "pending" | "succeeded" | "failed" | "timeout";
  error: string | null;
  snapshot: Snapshot | null;
  logs?: string[];
};

export function describeSnapshot(snapshot: Snapshot | null): string {
  if (!snapshot?.installed) {
    return "未安装";
  }
  return snapshot.workloads
    .map((w) => `${w.kind}/${w.name} ${w.ready}/${w.desired}`)
    .join(", ");
}

/** 等部署记录有结果，边等边打印 agent 的输出 */
export async function waitForDeployment(
  config: ApiConfig,
  id: string
): Promise<Deployment> {
  let printed = 0;
  let settled = false;
  const deadline = Date.now() + 20 * 60_000;
  while (Date.now() < deadline) {
    const { deployment } = await api<{ deployment: Deployment }>(
      config,
      "GET",
      `/api/deploy/deployments/${id}`
    );
    for (const line of (deployment.logs ?? []).slice(printed)) {
      console.log(`  | ${line}`);
    }
    printed = deployment.logs?.length ?? printed;
    if (deployment.status !== "pending") {
      if (settled) {
        return deployment;
      }
      // 结果可能比最后几行输出先到，再取一次把日志补齐
      settled = true;
    }
    await new Promise((done) => setTimeout(done, settled ? 500 : 1000));
  }
  throw new Error("等待部署结果超时");
}
