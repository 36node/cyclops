import { randomUUID } from "node:crypto";

import {
  FEATURE_APP_CLEANUP,
  PROTOCOL_VERSION,
  type Result,
  targetKey,
} from "@repo/agent-protocol";
import { type App, DeploymentStatus, db } from "@repo/db";

import { audit } from "./audit";
import { assertBrokerConnected, publishCommand } from "./connection";
import { getEnvironmentOrThrow, isEnvironmentOnline } from "./environment";
import {
  AgentOutdatedError,
  AppInvalidError,
  EnvironmentOfflineError,
} from "./errors";

const TTL_MS = 15 * 60_000;

/** Persist the deletion fence before publishing; failures never release it. */
export async function startAppCleanup(
  app: App,
  operator: string
): Promise<boolean> {
  if (app.externallyManaged) {
    throw new AppInvalidError("应用由外部控制端管理，仅可查看状态");
  }
  const environment = await getEnvironmentOrThrow(app.environmentId);
  if (!isEnvironmentOnline(environment)) {
    throw new EnvironmentOfflineError();
  }
  if (!environment.agentFeatures.includes(FEATURE_APP_CLEANUP)) {
    throw new AgentOutdatedError("请先升级 agent，当前版本不支持应用完整删除");
  }
  if (app.deletionFinishedAt) {
    return true;
  }
  if (
    app.deletionRequestId &&
    !app.deletionError &&
    app.deletionStartedAt &&
    Date.now() - app.deletionStartedAt.getTime() < TTL_MS
  ) {
    return false;
  }
  assertBrokerConnected();
  const requestId = `cl_${randomUUID().replaceAll("-", "")}`;
  const startedAt = new Date();
  const neverDeployed = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${app.key}))`;
    const current = await tx.app.findUniqueOrThrow({ where: { id: app.id } });
    if (current.deletionRequestId !== app.deletionRequestId) {
      throw new AppInvalidError("删除状态已变化，请刷新重试");
    }
    if (
      await tx.deployment.count({
        where: { appId: app.key, status: DeploymentStatus.PENDING },
      })
    ) {
      throw new AppInvalidError("应用有进行中的操作，稍后重试删除");
    }
    const count = await tx.deployment.count({ where: { appId: app.key } });
    await tx.app.update({
      where: { id: app.id },
      data: {
        deletionRequestId: requestId,
        deletionStartedAt: startedAt,
        deletionError: null,
        deletionFinishedAt: null,
      },
    });
    return count === 0;
  });
  await audit("app-cleanup", app.id, "delete", operator);
  try {
    await publishCommand(
      app.environmentId,
      {
        protocol: PROTOCOL_VERSION,
        requestId,
        action: "app.cleanup",
        appId: app.key,
        neverDeployed,
        target: {
          type: "helm",
          namespace: app.namespace,
          release: app.release,
        },
        issuedAt: startedAt.toISOString(),
        expiresAt: new Date(startedAt.getTime() + TTL_MS).toISOString(),
      },
      TTL_MS / 1000
    );
  } catch (error) {
    await db.app.updateMany({
      where: { id: app.id, deletionRequestId: requestId },
      data: { deletionError: "清理指令下发失败，请重试" },
    });
    throw error;
  }
  return false;
}

export async function recordAppCleanupResult(
  environmentId: string,
  result: Result
): Promise<boolean> {
  if (result.action !== "app.cleanup") {
    return false;
  }
  const { count } = await db.app.updateMany({
    where: {
      environmentId,
      deletionRequestId: result.requestId,
      deletionFinishedAt: null,
    },
    data:
      result.status === "succeeded"
        ? {
            deletionFinishedAt: new Date(result.finishedAt),
            deletionError: null,
          }
        : { deletionError: result.error ?? "agent 清理失败，请重试" },
  });
  if (result.status === "succeeded") {
    const app = await db.app.findFirst({
      where: {
        environmentId,
        deletionRequestId: result.requestId,
        deletionFinishedAt: { not: null },
      },
    });
    if (app) {
      await purgeApp(app);
      await audit("app", app.id, "delete", "agent");
    }
    return true;
  }
  return count > 0;
}

export async function assertAppNotDeleting(key: string): Promise<void> {
  const app = await db.app.findUnique({
    where: { key },
    select: { deletionStartedAt: true, externallyManaged: true },
  });
  if (app?.externallyManaged) {
    throw new AppInvalidError("应用由外部控制端管理，仅可查看状态");
  }
  if (app?.deletionStartedAt) {
    throw new AppInvalidError("应用正在删除或等待清理重试，不能修改或部署");
  }
}

export async function purgeApp(
  app: Pick<App, "id" | "key" | "environmentId" | "namespace" | "release">
): Promise<void> {
  const owned = { appId: app.key };
  await db.$transaction([
    // 先删操作记录（日志随它级联），版本被操作记录引用，要排在后面
    db.deployment.deleteMany({ where: owned }),
    db.release.deleteMany({ where: owned }),
    db.targetSecret.deleteMany({ where: owned }),
    db.targetConfig.deleteMany({ where: owned }),
    db.targetState.deleteMany({
      where: {
        environmentId: app.environmentId,
        key: targetKey({
          type: "helm",
          namespace: app.namespace,
          release: app.release,
        }),
      },
    }),
    db.app.deleteMany({ where: { id: app.id } }),
  ]);
}
