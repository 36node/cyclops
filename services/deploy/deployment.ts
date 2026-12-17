import {
  type Command,
  FEATURE_APP_CLEANUP,
  type LogEvent,
  PROTOCOL_VERSION,
  type Result,
  type Snapshot,
  type StateEvent,
  type Target,
  targetKey,
} from "@repo/agent-protocol";
import {
  type App,
  type Deployment,
  DeploymentAction,
  DeploymentStatus,
  DeployType,
  db,
  type Prisma,
  type Release,
} from "@repo/db";

import { syncNamespaceRegistry } from "./account-registry";
import { assertAppNotDeleting } from "./app-cleanup";
import { APP_PROFILE, appTargetRef } from "./app-target";
import { audit } from "./audit";
import { assertBrokerConnected, publishCommand } from "./connection";
import {
  fromDeployType,
  getEnvironmentOrThrow,
  isEnvironmentOnline,
} from "./environment";
import {
  AgentOutdatedError,
  DeploymentInProgressError,
  DeploymentNotFoundError,
  EnvironmentOfflineError,
  EnvironmentTypeMismatchError,
  ReleaseInvalidError,
  SecretInvalidError,
  TargetNotDeployedError,
  TargetOwnedError,
} from "./errors";
import type {
  DeploymentDetail,
  DeploymentStatusValue,
  DeploymentSummary,
  DeploymentTarget,
} from "./types";

/** 指令的有效期：agent 在这之后收到就不再执行 */
const COMMAND_TTL_MS = 5 * 60_000;
/** 指令过期后再等这么久还没有结果，就把部署记为超时 */
const RESULT_GRACE_MS = 10 * 60_000;
/** 下发后这么久没有收到 agent 的接收确认，就判定指令没送达 */
const ACCEPT_TIMEOUT_MS = 30_000;
/** agent 状态没变化时每 30 秒重发一次；超过这个时间没收到就不再当作当前状态 */
const STATE_STALE_MS = 90_000;

const STATUS_VALUES: Record<DeploymentStatus, DeploymentStatusValue> = {
  [DeploymentStatus.PENDING]: "pending",
  [DeploymentStatus.SUCCEEDED]: "succeeded",
  [DeploymentStatus.FAILED]: "failed",
  [DeploymentStatus.TIMEOUT]: "timeout",
};

type DeploymentWithRelease = Deployment & { release: Release };

function toSummary(deployment: DeploymentWithRelease): DeploymentSummary {
  return {
    id: deployment.id,
    appId: deployment.appId,
    version: deployment.release.version,
    environmentId: deployment.environmentId,
    profile: deployment.profile,
    action:
      deployment.action === DeploymentAction.DEPLOY ? "deploy" : "uninstall",
    status: STATUS_VALUES[deployment.status],
    target: deployment.target as Target,
    error: deployment.error,
    snapshot: (deployment.snapshot as Snapshot | null) ?? null,
    operator: deployment.operator,
    createdAt: deployment.createdAt.toISOString(),
    finishedAt: deployment.finishedAt?.toISOString() ?? null,
  };
}

type DeployTarget = Extract<Command, { action: "deploy" }>["target"];

/**
 * 没有上报过公钥的 agent 是 Secret 功能之前的版本：它不认识指令里的 secrets，
 * 会不带 Secret 直接部署。在这里拦住，而不是让应用带着缺失的配置启动。
 */
function assertAgentHandlesSecrets(
  environment: { id: string; publicKey: string | null },
  target: DeployTarget
): void {
  if (target.secrets && !environment.publicKey) {
    throw new SecretInvalidError(
      `这个版本声明了 Secret，但集群 ${environment.id} 的 agent 还没有上报公钥（需要升级 agent）`
    );
  }
}

/** 目标只能来自应用登记，版本只提供 chart、values 与 Secret 名称。 */
export function buildDeployTarget(
  app: Pick<App, "key" | "release" | "namespace">,
  release: Release
): DeployTarget {
  if (
    release.appId !== app.key ||
    release.type !== DeployType.HELM ||
    !(release.chartRef && release.chartVersion)
  ) {
    throw new ReleaseInvalidError("应用版本或 chart 引用不合法，不能部署");
  }
  const names = (release.manifest as { secrets?: string[] }).secrets ?? [];
  return {
    type: "helm",
    appId: app.key,
    release: app.release,
    namespace: app.namespace,
    chart: { ref: release.chartRef, version: release.chartVersion },
    values: (release.values ?? {}) as Record<string, unknown>,
    policy: { namespacedOnly: true, namePrefix: false },
    ...(names.length > 0 && { secrets: { appId: app.key, names } }),
  };
}

/** 把等了太久还没有结果的部署记为超时，避免一直卡在 pending 挡住后续操作 */
async function expireStaleDeployments(): Promise<void> {
  // agent 收到指令会立刻回一行确认；一直没有确认说明指令没送达（比如下发瞬间 agent 在重启）
  await db.deployment.updateMany({
    where: {
      status: DeploymentStatus.PENDING,
      acceptedAt: null,
      createdAt: { lt: new Date(Date.now() - ACCEPT_TIMEOUT_MS) },
    },
    data: {
      status: DeploymentStatus.FAILED,
      error: "指令没有送达 agent，请重试",
      finishedAt: new Date(),
    },
  });
  await db.deployment.updateMany({
    where: {
      status: DeploymentStatus.PENDING,
      expiresAt: { lt: new Date(Date.now() - RESULT_GRACE_MS) },
    },
    data: {
      status: DeploymentStatus.TIMEOUT,
      error: "agent 没有在限定时间内返回结果",
      finishedAt: new Date(),
    },
  });
}

/** 这个「应用 × 集群 × profile」最近一次部署；从没部署过时报错 */
async function findLastDeploy(key: {
  appId: string;
  environmentId: string;
  profile: string;
}): Promise<DeploymentWithRelease> {
  const last = await db.deployment.findFirst({
    where: { ...key, action: DeploymentAction.DEPLOY },
    include: { release: true },
    orderBy: { createdAt: "desc" },
  });
  if (!last) {
    throw new TargetNotDeployedError();
  }
  return last;
}

/**
 * 一个集群里的一个目标（release + namespace）只能属于一个应用。
 * 也要检查历史部署，避免新登记的应用覆盖仍在运行的旧 release。
 *
 * 看别的应用在这个目标上最近一次有结果的操作（失败的不算）：是部署就算占用，卸载了就不算。
 * 之后（或者从来）只有失败的部署时，只在 agent 还上报着这个目标时算占用：失败的安装
 * 可能在集群里留下了 release；集群里什么都没有的话，不能让一次失败的尝试永远占着这个位置。
 */
export async function assertTargetNotOwnedByAnotherApp(
  appId: string,
  environmentId: string,
  target: Target
): Promise<void> {
  const others = {
    environmentId,
    appId: { not: appId },
    target: { equals: target as Prisma.InputJsonValue },
  };
  const settled = await db.deployment.findFirst({
    where: { ...others, status: { not: DeploymentStatus.FAILED } },
    orderBy: { createdAt: "desc" },
  });
  const owned = (owner: string) =>
    new TargetOwnedError(
      `这个集群里的 ${targetKey(target)} 已经属于应用 ${owner}`
    );
  if (settled?.action === DeploymentAction.DEPLOY) {
    throw owned(settled.appId);
  }
  const failed = await db.deployment.findFirst({
    where: {
      ...others,
      action: DeploymentAction.DEPLOY,
      status: DeploymentStatus.FAILED,
      ...(settled && { createdAt: { gt: settled.createdAt } }),
    },
    orderBy: { createdAt: "desc" },
  });
  if (!failed) {
    return;
  }
  const reported = await db.targetState.findUnique({
    where: { environmentId_key: { environmentId, key: targetKey(target) } },
  });
  if (reported) {
    throw owned(failed.appId);
  }
}

type CreateDeploymentInput = { app: App; operator: string } & (
  | { action: "deploy"; release: Release }
  | { action: "uninstall" }
);

/** 只接受应用管理生成的版本。卸载沿用该应用上次部署的目标和版本。 */
export async function createDeployment(
  input: CreateDeploymentInput
): Promise<DeploymentSummary> {
  const { action, app } = input;
  await assertAppNotDeleting(app.key);
  const environment = await getEnvironmentOrThrow(app.environmentId);
  if (!environment.agentFeatures.includes(FEATURE_APP_CLEANUP)) {
    throw new AgentOutdatedError(
      "请升级 agent，以便部署和卸载时记录应用资源归属"
    );
  }

  const { release, target: previousTarget } =
    input.action === "uninstall"
      ? await findLastDeploy(appTargetRef(app))
      : { release: input.release, target: null };

  if (environment.type !== release.type) {
    throw new EnvironmentTypeMismatchError(
      `集群 ${environment.id} 的 agent 类型是 ${fromDeployType(environment.type)}，不能部署 ${fromDeployType(release.type)} 应用`
    );
  }
  if (!isEnvironmentOnline(environment)) {
    throw new EnvironmentOfflineError(`集群 ${environment.id} 的 agent 不在线`);
  }

  const deployTarget =
    action === "deploy" ? buildDeployTarget(app, release) : null;
  const targetRef: Target = deployTarget
    ? { type: "helm", release: app.release, namespace: app.namespace }
    : (previousTarget as Target);
  if (deployTarget) {
    await syncNamespaceRegistry(environment.id, app.namespace);
    assertAgentHandlesSecrets(environment, deployTarget);
    await assertTargetNotOwnedByAnotherApp(app.key, environment.id, targetRef);
  }
  // 先确认能下发，再建记录，避免留下一条发不出去的 pending
  assertBrokerConnected();

  await expireStaleDeployments();
  const pending = await db.deployment.findFirst({
    where: {
      appId: release.appId,
      environmentId: environment.id,
      profile: APP_PROFILE,
      status: DeploymentStatus.PENDING,
    },
  });
  if (pending) {
    throw new DeploymentInProgressError();
  }

  const now = Date.now();
  const expiresAt = new Date(now + COMMAND_TTL_MS);
  const deployment = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${app.key}))`;
    const current = await tx.app.findUnique({ where: { key: app.key } });
    if (!current || current.deletionStartedAt) {
      throw new DeploymentInProgressError();
    }
    if (
      await tx.deployment.count({
        where: { appId: app.key, status: DeploymentStatus.PENDING },
      })
    ) {
      throw new DeploymentInProgressError();
    }
    return await tx.deployment.create({
      data: {
        appId: release.appId,
        releaseId: release.id,
        environmentId: environment.id,
        profile: APP_PROFILE,
        action:
          action === "deploy"
            ? DeploymentAction.DEPLOY
            : DeploymentAction.UNINSTALL,
        target: targetRef as Prisma.InputJsonValue,
        operator: input.operator,
        expiresAt,
      },
      include: { release: true },
    });
  });

  const command = {
    protocol: PROTOCOL_VERSION,
    requestId: deployment.id,
    issuedAt: new Date(now).toISOString(),
    expiresAt: expiresAt.toISOString(),
    action,
    appId: app.key,
    target: deployTarget ?? targetRef,
  };

  await audit(
    "deployment",
    `${release.appId}/${environment.id}/${APP_PROFILE}`,
    action === "deploy" ? "update" : "delete",
    input.operator
  );

  try {
    await publishCommand(environment.id, command, COMMAND_TTL_MS / 1000);
  } catch (error) {
    const failed = await db.deployment.update({
      where: { id: deployment.id },
      data: {
        status: DeploymentStatus.FAILED,
        error: `指令下发失败: ${error instanceof Error ? error.message : String(error)}`,
        finishedAt: new Date(),
      },
      include: { release: true },
    });
    return toSummary(failed);
  }

  return toSummary(deployment);
}

export async function getDeployment(id: string): Promise<DeploymentDetail> {
  await expireStaleDeployments();
  const deployment = await db.deployment.findUnique({
    where: { id },
    include: { release: true, logs: { orderBy: { seq: "asc" } } },
  });
  if (!deployment) {
    throw new DeploymentNotFoundError();
  }
  return {
    ...toSummary(deployment),
    logs: deployment.logs.map((log) => log.line),
  };
}

/**
 * 每个「应用 × 集群 × profile」最近一次操作，加上 agent 上报的当前状态。
 * 状态来自 TargetState 表（agent 主动推送），这里不向 agent 发请求。
 */
export async function listDeploymentTargets(
  filter: { environmentId?: string; appId?: string; profile?: string } = {}
): Promise<DeploymentTarget[]> {
  await expireStaleDeployments();
  const [deployments, states, environments] = await Promise.all([
    db.deployment.findMany({
      where: {
        appId: filter.appId,
        environmentId: filter.environmentId,
        profile: filter.profile,
      },
      include: { release: true },
      orderBy: { createdAt: "desc" },
      distinct: ["appId", "environmentId", "profile"],
    }),
    db.targetState.findMany({
      where: filter.environmentId
        ? { environmentId: filter.environmentId }
        : undefined,
    }),
    db.environment.findMany(),
  ]);

  const online = new Set(
    environments
      .filter(isEnvironmentOnline)
      .map((environment) => environment.id)
  );
  const stateByKey = new Map(
    states.map((state) => [`${state.environmentId}/${state.key}`, state])
  );
  const freshAfter = Date.now() - STATE_STALE_MS;

  return deployments.map((deployment) => {
    const summary = toSummary(deployment);
    const state = stateByKey.get(
      `${summary.environmentId}/${targetKey(summary.target)}`
    );
    const usable =
      state &&
      online.has(summary.environmentId) &&
      state.reportedAt.getTime() > freshAfter;
    return {
      ...summary,
      online: online.has(summary.environmentId),
      live: usable ? (state.snapshot as Snapshot) : null,
      liveAt: usable ? state.reportedAt.toISOString() : null,
    };
  });
}

// ─── agent 回传 ─────────────────────────────────────────────────────────────

/** 记录 agent 主动上报的目标状态。时间用 cyclops 收到的时间，不依赖 agent 的时钟。 */
export async function recordTargetState(event: StateEvent): Promise<void> {
  const data = {
    target: event.target as Prisma.InputJsonValue,
    snapshot: event.snapshot as Prisma.InputJsonValue,
    reportedAt: new Date(),
  };
  await db.targetState.upsert({
    where: {
      environmentId_key: {
        environmentId: event.envId,
        key: targetKey(event.target),
      },
    },
    create: {
      environmentId: event.envId,
      key: targetKey(event.target),
      ...data,
    },
    update: data,
  });
}

/** 记录执行输出。按 (deploymentId, seq) 幂等，重复投递不会产生重复行。 */
export async function recordDeploymentLog(event: LogEvent): Promise<void> {
  const exists = await db.deployment.count({ where: { id: event.requestId } });
  if (exists === 0) {
    return;
  }
  await db.deployment.updateMany({
    where: { id: event.requestId, acceptedAt: null },
    data: { acceptedAt: new Date() },
  });
  await db.deploymentLog.createMany({
    data: [
      {
        deploymentId: event.requestId,
        seq: event.seq,
        line: event.line,
        at: new Date(event.at),
      },
    ],
    skipDuplicates: true,
  });
}

/**
 * 记录 agent 的最终结果。返回这条结果是否对应本库里的部署
 * （调用方据此决定是否清除 retained 消息）。幂等：已有终态的部署不再改。
 */
export async function recordDeploymentResult(result: Result): Promise<boolean> {
  const exists = await db.deployment.count({ where: { id: result.requestId } });
  if (exists === 0) {
    return false;
  }
  await db.deployment.updateMany({
    where: {
      id: result.requestId,
      // 被判为超时或未送达之后结果才到的，以实际结果为准
      status: { in: [DeploymentStatus.PENDING, DeploymentStatus.TIMEOUT] },
    },
    data: {
      status:
        result.status === "succeeded"
          ? DeploymentStatus.SUCCEEDED
          : DeploymentStatus.FAILED,
      error: result.error ?? null,
      snapshot: result.snapshot as Prisma.InputJsonValue | undefined,
      finishedAt: new Date(result.finishedAt),
    },
  });
  return true;
}
