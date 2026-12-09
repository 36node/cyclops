import {
  FEATURE_NAMESPACE_PATTERNS,
  type Presence,
  publicKeyFingerprint,
} from "@repo/agent-protocol";
import { DeployType, db, type Environment, EnvironmentStatus } from "@repo/db";

import { audit } from "./audit";
import { AgentOutdatedError, EnvironmentNotFoundError } from "./errors";
import type { DeployTypeValue, EnvironmentSummary } from "./types";

/** agent 每 30 秒发一次心跳；超过这个时间没有心跳就不再认为在线 */
const ONLINE_GRACE_MS = 100_000;

// 只支持 helm（ADR-0003）。枚举里的 COMPOSE 只为兼容旧数据保留，不再写入
export const toDeployType = (_type: DeployTypeValue): DeployType =>
  DeployType.HELM;

export const fromDeployType = (_type: DeployType): DeployTypeValue => "helm";

export function isEnvironmentOnline(environment: Environment): boolean {
  return (
    environment.revokedAt === null &&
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
    revoked: environment.revokedAt !== null,
    credentialIssuedAt: environment.credentialIssuedAt?.toISOString() ?? null,
    lastSeenAt: environment.lastSeenAt?.toISOString() ?? null,
    publicKeyFingerprint: environment.publicKeyFingerprint,
  };
}

/**
 * 处理 agent 的 presence 消息。集群必须先在 cyclops 里登记（见 access.ts），
 * 这里只更新已登记集群的在线状态；broker 的 ACL 保证了 envId 就是发送方自己。
 */
export async function recordPresence(presence: Presence): Promise<void> {
  const online = presence.status === "online";
  await db.environment.updateMany({
    where: { id: presence.envId, revokedAt: null },
    data: {
      status: online ? EnvironmentStatus.ONLINE : EnvironmentStatus.OFFLINE,
      agentVersion: presence.agentVersion,
      // 用 cyclops 收到的时间，不依赖 agent 的时钟；能力以上线时报的为准
      ...(online && {
        lastSeenAt: new Date(),
        agentFeatures: presence.features ?? [],
      }),
    },
  });
  await recordPublicKey(presence);
}

/**
 * 记下 agent 上报的公钥。只在带了公钥、且和已存的不同时才写：
 * 离线消息（遗嘱）里没有公钥，不能因此把已存的清掉。公钥换了要留审计记录。
 */
async function recordPublicKey(presence: Presence): Promise<void> {
  if (!presence.publicKey) {
    return;
  }
  const { count } = await db.environment.updateMany({
    where: {
      id: presence.envId,
      revokedAt: null,
      OR: [{ publicKey: null }, { publicKey: { not: presence.publicKey } }],
    },
    data: {
      publicKey: presence.publicKey,
      publicKeyFingerprint: await publicKeyFingerprint(presence.publicKey),
    },
  });
  if (count > 0) {
    await audit("environment-key", presence.envId, "update", "agent");
  }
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
    throw new EnvironmentNotFoundError(`集群 ${id} 不存在`);
  }
  return environment;
}

/** 命名空间模式（模板、删除命名空间）要 agent 支持；旧 agent 会忽略模板字段，悄悄少了 Secrets */
export function assertNamespacePatternSupport(environment: {
  id: string;
  agentFeatures: string[];
}): void {
  if (!environment.agentFeatures.includes(FEATURE_NAMESPACE_PATTERNS)) {
    throw new AgentOutdatedError(
      `集群 ${environment.id} 的 agent 版本太旧，不支持命名空间模式（模板、删除命名空间），先升级 agent`
    );
  }
}
