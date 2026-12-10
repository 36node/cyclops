import { randomUUID } from "node:crypto";

import {
  FEATURE_ACCOUNT_REGISTRY,
  MAX_SECRET_BYTES,
  namespaceTarget,
  registryHostSchema,
  registrySnapshotSchema,
  registrySyncContext,
  registryUsernameSchema,
  sealSecret,
} from "@repo/agent-protocol";
import { db } from "@repo/db";
import z from "zod";

import { audit } from "./audit";
import { getEnvironmentOrThrow, isEnvironmentOnline } from "./environment";
import {
  AgentOutdatedError,
  EnvironmentOfflineError,
  NamespaceForbiddenError,
  SecretInvalidError,
} from "./errors";
import {
  decryptRegistryPassword,
  encryptRegistryPassword,
} from "./registry-crypto";
import { requestAgent } from "./request";
import type { Viewer } from "./viewer";

const inputSchema = z.object({
  host: registryHostSchema,
  username: registryUsernameSchema,
  password: z.string().min(1).max(16_384),
});
const ownerSchema = z.string().trim().min(1).max(255);
const publicFields = {
  id: true,
  host: true,
  username: true,
  updatedAt: true,
} as const;

export async function listAccountRegistry(viewer: Viewer) {
  const [credentials, namespaces] = await Promise.all([
    db.registryCredential.findMany({
      where: { owner: viewer.username },
      select: publicFields,
      orderBy: { host: "asc" },
    }),
    db.clusterNamespace.findMany({
      where: { owner: viewer.username },
      select: {
        environmentId: true,
        name: true,
        registryVersion: true,
        registrySyncedVersion: true,
        registryError: true,
        registryMigrationPending: true,
      },
      orderBy: [{ environmentId: "asc" }, { name: "asc" }],
    }),
  ]);
  return {
    credentials: credentials.map((row) => ({
      ...row,
      updatedAt: row.updatedAt.toISOString(),
    })),
    namespaces,
  };
}

export async function saveAccountRegistry(
  viewer: Viewer,
  raw: unknown
): Promise<void> {
  const result = inputSchema.safeParse(raw);
  if (!result.success) {
    throw new SecretInvalidError("请填写有效的仓库地址、用户名和密码");
  }
  const { host, username, password } = result.data;
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`registry:${viewer.username}`}))`;
    const existing = await tx.registryCredential.findUnique({
      where: { owner_host: { owner: viewer.username, host } },
    });
    const current = await tx.registryCredential.findMany({
      where: { owner: viewer.username },
    });
    const snapshot = current
      .filter((entry) => entry.host !== host)
      .map((entry) => ({
        host: entry.host,
        username: entry.username,
        password: decryptRegistryPassword(
          entry.id,
          entry.owner,
          entry.ciphertext
        ),
      }));
    snapshot.push({ host, username, password });
    if (
      !registrySnapshotSchema.safeParse(snapshot).success ||
      Buffer.byteLength(JSON.stringify(snapshot)) > MAX_SECRET_BYTES
    ) {
      throw new SecretInvalidError(
        "账号仓库凭证总量超过上限（200 个仓库、64 KiB）"
      );
    }
    const id = existing?.id ?? randomUUID();
    const ciphertext = encryptRegistryPassword(id, viewer.username, password);
    await tx.registryCredential.upsert({
      where: { owner_host: { owner: viewer.username, host } },
      create: { id, owner: viewer.username, host, username, ciphertext },
      update: { username, ciphertext },
    });
    await tx.clusterNamespace.updateMany({
      where: { owner: viewer.username },
      data: { registryVersion: { increment: 1 }, registryError: null },
    });
  });
  await audit(
    "registry-credential",
    `${viewer.username}/${host}`,
    "update",
    viewer.username
  );
  await syncOwner(viewer.username);
}

export async function deleteAccountRegistry(
  viewer: Viewer,
  host: string
): Promise<void> {
  const parsed = registryHostSchema.safeParse(host);
  if (!parsed.success) {
    throw new SecretInvalidError("仓库地址无效");
  }
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`registry:${viewer.username}`}))`;
    await tx.registryCredential.deleteMany({
      where: { owner: viewer.username, host },
    });
    await tx.clusterNamespace.updateMany({
      where: { owner: viewer.username },
      data: { registryVersion: { increment: 1 }, registryError: null },
    });
  });
  await audit(
    "registry-credential",
    `${viewer.username}/${host}`,
    "delete",
    viewer.username
  );
  await syncOwner(viewer.username);
}

async function syncOwner(owner: string) {
  const rows = await db.clusterNamespace.findMany({ where: { owner } });
  await Promise.allSettled(
    rows.map((row) => syncNamespaceRegistry(row.environmentId, row.name))
  );
}

export async function transferNamespaceOwner(
  viewer: Viewer,
  environmentId: string,
  name: string,
  rawOwner: string
): Promise<void> {
  if (!viewer.isAdmin) {
    throw new NamespaceForbiddenError("只有管理员能更改归属账号");
  }
  const owner = ownerSchema.parse(rawOwner);
  await db.clusterNamespace.update({
    where: { environmentId_name: { environmentId, name } },
    data: { owner, registryVersion: { increment: 1 }, registryError: null },
  });
  await audit(
    "namespace",
    `${environmentId}/${name}:owner=${owner}`,
    "update",
    viewer.username
  );
  await syncNamespaceRegistry(environmentId, name).catch(() => {
    /* 同步错误已持久化，心跳会重试。 */
  });
}

export async function syncNamespaceRegistry(
  environmentId: string,
  namespace: string
): Promise<void> {
  const where = { environmentId_name: { environmentId, name: namespace } };
  const row = await db.clusterNamespace.findUnique({ where });
  if (!row) {
    return; // Legacy .cyclops targets have no namespace registration.
  }
  try {
    if (row.registryMigrationPending) {
      throw new SecretInvalidError(
        "旧命名空间凭证尚未迁移，请管理员确认后启用账号默认凭证"
      );
    }
    if (!row.owner) {
      throw new SecretInvalidError(
        "命名空间尚未指定归属账号，请管理员先完成迁移"
      );
    }
    const environment = await getEnvironmentOrThrow(environmentId);
    if (!isEnvironmentOnline(environment)) {
      throw new EnvironmentOfflineError("agent 离线，仓库凭证等待同步");
    }
    if (
      !(
        environment.agentFeatures.includes(FEATURE_ACCOUNT_REGISTRY) &&
        environment.publicKey
      )
    ) {
      throw new AgentOutdatedError("请升级 agent 以支持账号仓库凭证");
    }
    const credentials = await db.registryCredential.findMany({
      where: { owner: row.owner },
      orderBy: { host: "asc" },
    });
    const entries = credentials.map((entry) => ({
      host: entry.host,
      username: entry.username,
      password: decryptRegistryPassword(
        entry.id,
        entry.owner,
        entry.ciphertext
      ),
    }));
    const sealed = await sealSecret(
      environment.publicKey,
      registrySyncContext(
        environmentId,
        namespace,
        row.owner,
        row.registryVersion
      ),
      JSON.stringify(entries)
    );
    await requestAgent(
      environmentId,
      {
        action: "registry.sync",
        target: namespaceTarget(namespace),
        owner: row.owner,
        version: row.registryVersion,
        sealed,
      },
      { timeoutMs: 30_000 }
    );
    const updated = await db.clusterNamespace.updateMany({
      where: {
        environmentId,
        name: namespace,
        owner: row.owner,
        registryVersion: row.registryVersion,
      },
      data: { registrySyncedVersion: row.registryVersion, registryError: null },
    });
    if (!updated.count) {
      throw new SecretInvalidError("凭证或归属已变化，请重试部署");
    }
  } catch (error) {
    await db.clusterNamespace.updateMany({
      where: {
        environmentId,
        name: namespace,
        registryVersion: row.registryVersion,
      },
      data: {
        registryError: error instanceof Error ? error.message : "同步失败",
      },
    });
    throw error;
  }
}

/** Heartbeats repair offline or failed synchronizations; no in-memory task is required for recovery. */
export async function syncPendingRegistry(
  environmentId: string
): Promise<void> {
  const rows = await db.clusterNamespace.findMany({ where: { environmentId } });
  await Promise.allSettled(
    rows
      .filter(
        (row) =>
          row.registryVersion !== row.registrySyncedVersion || row.registryError
      )
      .map((row) => syncNamespaceRegistry(environmentId, row.name))
  );
}

export async function enableNamespaceRegistry(
  viewer: Viewer,
  environmentId: string,
  namespace: string
): Promise<void> {
  if (!viewer.isAdmin) {
    throw new NamespaceForbiddenError("只有管理员能确认凭证迁移");
  }
  const where = { environmentId_name: { environmentId, name: namespace } };
  const row = await db.clusterNamespace.findUniqueOrThrow({ where });
  if (!row.owner) {
    throw new SecretInvalidError("请先指定归属账号");
  }
  await db.clusterNamespace.update({
    where,
    data: {
      registryMigrationPending: false,
      registryVersion: { increment: 1 },
      registryError: null,
    },
  });
  await audit(
    "namespace",
    `${environmentId}/${namespace}:registry-migration`,
    "update",
    viewer.username
  );
  await syncNamespaceRegistry(environmentId, namespace).catch(() => {
    /* 同步错误已持久化，心跳会重试。 */
  });
}
