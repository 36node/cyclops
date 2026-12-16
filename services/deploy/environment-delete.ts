import { nameSchema } from "@repo/agent-protocol";
import {
  type ClusterNamespace,
  ConfigAuditOperation,
  db,
  type Prisma,
} from "@repo/db";
import z from "zod";

import { isEnvironmentOnline } from "./environment";
import {
  AdminRequiredError,
  EnvironmentDeleteBlockedError,
  EnvironmentDeleteConfirmationError,
  EnvironmentNotFoundError,
} from "./errors";
import { personalNamespace } from "./namespace";
import type { Viewer } from "./viewer";

const deleteSchema = z.object({ id: nameSchema, confirmation: nameSchema });

/** 浏览应用时自动登记的个人空间不应让空集群永远无法移除。保留调整过权限、归属或已同步凭证的空间。 */
function isUnusedPersonalNamespace(row: ClusterNamespace): boolean {
  return (
    row.name.startsWith("u-") &&
    !!row.createdBy &&
    row.owner === row.createdBy &&
    row.accounts.length === 1 &&
    row.accounts[0] === row.createdBy &&
    row.pattern === null &&
    !row.registryMigrationPending &&
    row.registryError === null &&
    row.registryVersion === 0 &&
    row.registrySyncedVersion === -1 &&
    row.name === personalNamespace(row.createdBy)
  );
}

async function deletionBlocker(
  client: Prisma.TransactionClient,
  id: string
): Promise<string | null> {
  const environment = await client.environment.findUnique({
    where: { id },
    include: { _count: true, namespaces: true },
  });
  if (!environment) {
    throw new EnvironmentNotFoundError();
  }

  const counts = environment._count;
  if (counts.apps) {
    return `还有 ${counts.apps} 个应用，请先删除应用。`;
  }
  if (counts.deployments || counts.targetStates) {
    return "仍有部署记录或目标快照，不能删除集群。";
  }
  if (counts.targetConfigs || counts.targetSecrets || counts.namespaceSecrets) {
    return "仍有变量或 Secret 登记，不能删除集群。";
  }
  if (
    counts.namespacePatterns ||
    !environment.namespaces.every(isUnusedPersonalNamespace)
  ) {
    return "仍有命名空间配置或仓库凭证同步记录，不能删除集群。";
  }
  if (isEnvironmentOnline(environment)) {
    return "agent 仍在线，请先停止 agent 或吊销凭证。";
  }
  return null;
}

export function getEnvironmentDeletionBlocker(viewer: Viewer, id: string) {
  if (!viewer.isAdmin) {
    throw new AdminRequiredError();
  }
  return deletionBlocker(db, id);
}

/** 只删除 Cyclops 登记，不向集群下发指令。 */
export async function deleteEnvironment(
  viewer: Viewer,
  input: unknown
): Promise<void> {
  if (!viewer.isAdmin) {
    throw new AdminRequiredError();
  }
  const parsed = deleteSchema.safeParse(input);
  if (!parsed.success || parsed.data.id !== parsed.data.confirmation) {
    throw new EnvironmentDeleteConfirmationError();
  }
  const { id } = parsed.data;
  await db.$transaction(async (tx) => {
    // 集群行锁与心跳、凭证变更和外键插入互斥；命名空间锁防止检查后归属或同步状态变化。
    await tx.$executeRaw`SELECT id FROM "Environment" WHERE id = ${id} FOR UPDATE`;
    await tx.$executeRaw`SELECT name FROM "ClusterNamespace" WHERE environment_id = ${id} FOR UPDATE`;
    const reason = await deletionBlocker(tx, id);
    if (reason) {
      throw new EnvironmentDeleteBlockedError(reason);
    }

    await tx.clusterNamespace.deleteMany({ where: { environmentId: id } });
    await tx.environment.delete({ where: { id } });
    // 登记集群时用此记录阻止旧 ID 重新获得权限，审计和删除必须一起提交。
    await tx.configAuditLog.create({
      data: {
        resourceType: "environment",
        resourceId: id,
        operation: ConfigAuditOperation.DELETE,
        operatorId: viewer.username,
        operatorName: viewer.username,
      },
    });
  });
}
