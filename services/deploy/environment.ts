import type { Presence } from "@repo/agent-protocol";
import { DeployType, db, type Environment, EnvironmentStatus } from "@repo/db";

import { EnvironmentNotFoundError } from "./errors";
import type { DeployTypeValue, EnvironmentSummary } from "./types";

/** agent 每 30 秒发一次心跳；超过这个时间没有心跳就不再认为在线 */
const ONLINE_GRACE_MS = 100_000;

export const toDeployType = (type: DeployTypeValue): DeployType =>
  type === "helm" ? DeployType.HELM : DeployType.COMPOSE;

export const fromDeployType = (type: DeployType): DeployTypeValue =>
  type === DeployType.HELM ? "helm" : "compose";

export function isEnvironmentOnline(environment: Environment): boolean {
  return (
    environment.status === EnvironmentStatus.ONLINE &&
    environment.lastSeenAt !== null &&
    Date.now() - environment.lastSeenAt.getTime() < ONLINE_GRACE_MS
  );
}

function toSummary(environment: Environment): EnvironmentSummary {
  return {
    id: environment.id,
    name: environment.name,
    type: fromDeployType(environment.type),
    online: isEnvironmentOnline(environment),
    agentVersion: environment.agentVersion,
    lastSeenAt: environment.lastSeenAt?.toISOString() ?? null,
  };
}

/** 处理 agent 的 presence 消息。环境不需要预先登记，agent 上线即出现。 */
export async function recordPresence(presence: Presence): Promise<void> {
  const online = presence.status === "online";
  const data = {
    type: toDeployType(presence.type),
    status: online ? EnvironmentStatus.ONLINE : EnvironmentStatus.OFFLINE,
    agentVersion: presence.agentVersion,
    ...(online && { lastSeenAt: new Date(presence.at) }),
  };

  await db.environment.upsert({
    where: { id: presence.envId },
    create: { id: presence.envId, name: presence.envId, ...data },
    update: data,
  });
}

export async function listEnvironments(): Promise<EnvironmentSummary[]> {
  const environments = await db.environment.findMany({
    orderBy: { id: "asc" },
  });
  return environments.map(toSummary);
}

export async function getEnvironmentOrThrow(id: string): Promise<Environment> {
  const environment = await db.environment.findUnique({ where: { id } });
  if (!environment) {
    throw new EnvironmentNotFoundError(`环境 ${id} 不存在`);
  }
  return environment;
}
