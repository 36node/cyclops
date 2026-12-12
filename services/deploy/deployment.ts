import {
  type Command,
  FEATURE_APP_CLEANUP,
  type LogEvent,
  type Manifest,
  mergeValues,
  PROTOCOL_VERSION,
  type Profile,
  type Result,
  type Snapshot,
  type StateEvent,
  type Target,
  targetKey,
} from "@repo/agent-protocol";
import {
  type Deployment,
  DeploymentAction,
  DeploymentStatus,
  DeployType,
  db,
  type Environment,
  type Prisma,
  type Release,
} from "@repo/db";

import { syncNamespaceRegistry } from "./account-registry";
import { assertAppNotDeleting } from "./app-cleanup";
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
  ProfileNotFoundError,
  ReleaseInvalidError,
  SecretInvalidError,
  TargetNotDeployedError,
  TargetOwnedError,
} from "./errors";
import { getReleaseOrThrow, releaseProfiles } from "./release";
import type {
  CreateDeploymentInput,
  DeploymentDetail,
  DeploymentStatusValue,
  DeploymentSummary,
  DeploymentTarget,
  VariableValue,
} from "./types";
import { applicableOverrides, getOverrides, setValuePath } from "./variables";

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

/**
 * 这次部署需要的 Secret：只有变量名。profile 是从别的 profile 复制出来的（PR 预览）时，
 * 带上来源目标，缺的变量由 agent 在集群内从来源的 Secret 复制。
 */
function secretSpec(
  release: Release,
  profile: Profile,
  target: Target
): NonNullable<DeployTarget["secrets"]> | undefined {
  const names = (release.manifest as Manifest).secrets ?? [];
  if (names.length === 0) {
    return;
  }
  const source = profile.aliasOf
    ? releaseProfiles(release)[profile.aliasOf]
    : undefined;
  const sourceName = `${release.appId}-${profile.aliasOf}`;
  const copyFrom = source && {
    type: "helm" as const,
    release: source.release ?? sourceName,
    namespace: source.namespace ?? sourceName,
  };
  const copyable =
    copyFrom &&
    (copyFrom.release !== target.release ||
      copyFrom.namespace !== target.namespace);
  return {
    appId: release.appId,
    names,
    ...(copyable && { copyFrom }),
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

/** 版本 + profile → 下发给 agent 的目标。名字默认 <appId>-<profile>。 */
export function buildDeployTarget(
  release: Release,
  profileName: string,
  overrides: Record<string, VariableValue> = {}
): Extract<Command, { action: "deploy" }>["target"] {
  const profile = releaseProfiles(release)[profileName];
  if (!profile) {
    throw new ProfileNotFoundError(
      `版本 ${release.version} 里没有 profile ${profileName}（.cyclops/envs/${profileName}.yaml）`
    );
  }
  const defaultName = `${release.appId}-${profileName}`;

  // 只支持 helm（ADR-0003）。库里可能还有以前的 compose 版本，不能再部署
  if (
    release.type !== DeployType.HELM ||
    !(release.chartRef && release.chartVersion)
  ) {
    throw new ReleaseInvalidError("版本缺少 chart 引用，不能部署");
  }
  // 优先级：界面上的变量覆盖 > profile > 基础 values
  const values = mergeValues(
    (release.values ?? {}) as Record<string, unknown>,
    profile.values ?? {}
  );
  for (const [path, value] of Object.entries(overrides)) {
    setValuePath(values, path, value);
  }
  const target = {
    type: "helm" as const,
    release: profile.release ?? defaultName,
    namespace: profile.namespace ?? defaultName,
  };
  const secrets = secretSpec(release, profile, target);
  return {
    ...target,
    chart: { ref: release.chartRef, version: release.chartVersion },
    values,
    ...(secrets && { secrets }),
  };
}

export function toTargetRef(
  target: ReturnType<typeof buildDeployTarget>
): Target {
  return {
    type: "helm",
    release: target.release,
    namespace: target.namespace,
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
 * profile 里可以自己指定 release / namespace，没有这个检查的话，
 * 一个应用的 token 就能把别的应用的 release 覆盖掉。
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

/** 下发前对部署目标的检查和补充 */
async function prepareDeployTarget(
  appId: string,
  environment: Environment,
  deployTarget: DeployTarget
): Promise<void> {
  if ((await db.app.count({ where: { key: appId } })) > 0) {
    // 界面上创建的应用（ADR-0004）：agent 部署前检查 chart，namespace 由 agent 建
    deployTarget.appId = appId;
    deployTarget.policy = { namespacedOnly: true, namePrefix: false };
    await syncNamespaceRegistry(environment.id, deployTarget.namespace);
  }
  assertAgentHandlesSecrets(environment, deployTarget);
  await assertTargetNotOwnedByAnotherApp(
    appId,
    environment.id,
    toTargetRef(deployTarget)
  );
}

async function assertResourceTracking(appId: string, environment: Environment) {
  const uiApp = await db.app.findUnique({ where: { key: appId } });
  if (uiApp && !environment.agentFeatures.includes(FEATURE_APP_CLEANUP)) {
    throw new AgentOutdatedError(
      "请升级 agent，以便部署和卸载时记录应用资源归属"
    );
  }
}

/** 发起一次部署或卸载：校验集群 → 记录 → 通过 MQTT 下发给集群的 agent。 */
export async function createDeployment(
  input: CreateDeploymentInput
): Promise<DeploymentSummary> {
  await assertAppNotDeleting(input.appId);
  const action = input.action ?? "deploy";
  const environment = await getEnvironmentOrThrow(input.environmentId);
  await assertResourceTracking(input.appId, environment);
  // 卸载针对的是「上一次部署出来的东西」：版本和目标都从那次部署记录里取。
  // 不能用最新版本去算：最新版本可能已经没有这个 profile，或者 release / namespace 改了名。
  const deployed =
    action === "uninstall"
      ? await findLastDeploy({
          appId: input.appId,
          environmentId: environment.id,
          profile: input.profile,
        })
      : null;
  const release =
    deployed?.release ?? (await getReleaseOrThrow(input.appId, input.version));

  if (environment.type !== release.type) {
    throw new EnvironmentTypeMismatchError(
      `集群 ${environment.id} 的 agent 类型是 ${fromDeployType(environment.type)}，不能部署 ${fromDeployType(release.type)} 应用`
    );
  }
  if (!isEnvironmentOnline(environment)) {
    throw new EnvironmentOfflineError(`集群 ${environment.id} 的 agent 不在线`);
  }

  const overrides = applicableOverrides(
    release,
    await getOverrides({
      appId: release.appId,
      environmentId: environment.id,
      profile: input.profile,
    })
  );
  const deployTarget = deployed
    ? null
    : buildDeployTarget(release, input.profile, overrides);
  const targetRef = deployTarget
    ? toTargetRef(deployTarget)
    : (deployed?.target as Target);
  if (deployTarget) {
    await prepareDeployTarget(release.appId, environment, deployTarget);
  }
  // 先确认能下发，再建记录，避免留下一条发不出去的 pending
  assertBrokerConnected();

  await expireStaleDeployments();
  const pending = await db.deployment.findFirst({
    where: {
      appId: release.appId,
      environmentId: environment.id,
      profile: input.profile,
      status: DeploymentStatus.PENDING,
    },
  });
  if (pending) {
    throw new DeploymentInProgressError();
  }

  const now = Date.now();
  const expiresAt = new Date(now + COMMAND_TTL_MS);
  const deployment = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.appId}))`;
    const app = await tx.app.findUnique({ where: { key: input.appId } });
    if (app?.deletionStartedAt) {
      throw new DeploymentInProgressError();
    }
    if (
      await tx.deployment.count({
        where: { appId: input.appId, status: DeploymentStatus.PENDING },
      })
    ) {
      throw new DeploymentInProgressError();
    }
    return await tx.deployment.create({
      data: {
        appId: release.appId,
        releaseId: release.id,
        environmentId: environment.id,
        profile: input.profile,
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
    appId: (await db.app.findUnique({ where: { key: input.appId } }))?.key,
    target: deployTarget ?? targetRef,
  };

  await audit(
    "deployment",
    `${release.appId}/${environment.id}/${input.profile}`,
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

export async function listDeployments(
  filter: { appId?: string; environmentId?: string; profile?: string } = {}
): Promise<DeploymentSummary[]> {
  await expireStaleDeployments();
  const deployments = await db.deployment.findMany({
    where: filter,
    include: { release: true },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return deployments.map(toSummary);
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

/** 上一个成功部署过、且和当前不同的版本，用于回滚；没有时返回 null */
export async function getRollbackVersion(key: {
  appId: string;
  environmentId: string;
  profile: string;
}): Promise<string | null> {
  const succeeded = await db.deployment.findMany({
    where: {
      ...key,
      action: DeploymentAction.DEPLOY,
      status: DeploymentStatus.SUCCEEDED,
    },
    include: { release: true },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  const current = succeeded[0]?.release.version;
  return (
    succeeded.find((deployment) => deployment.release.version !== current)
      ?.release.version ?? null
  );
}
