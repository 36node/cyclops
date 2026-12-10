import { randomInt } from "node:crypto";

import {
  chartLocation,
  chartVersionsSchema,
  isReady,
  nameSchema,
  type Snapshot,
  type Target,
} from "@repo/agent-protocol";
import {
  type App,
  type Deployment,
  DeploymentAction,
  DeploymentStatus,
  DeployType,
  db,
  Prisma,
  type Release,
} from "@repo/db";
import { parse as parseYaml } from "yaml";
import z from "zod";

import { syncNamespaceRegistry } from "./account-registry";
import { assertAppNotDeleting, purgeApp, startAppCleanup } from "./app-cleanup";
import { audit } from "./audit";
import { createDeployment, listDeploymentTargets } from "./deployment";
import { getEnvironmentOrThrow, isEnvironmentOnline } from "./environment";
import {
  AppInvalidError,
  AppNotFoundError,
  DeploymentInProgressError,
  NamespaceForbiddenError,
  TargetForbiddenError,
} from "./errors";
import {
  assertNamespaceAccess,
  listUsableNamespaces,
  type Viewer,
} from "./namespace";
import {
  loadObservedStates,
  type ObservedState,
  observedStatus,
} from "./observed-app";
import { requestAgent } from "./request";
import type { DeploymentStatusValue, TargetRef } from "./types";
import type { ValuesChange } from "./values-merge";

/**
 * 界面上创建的应用（ADR-0004）：一个 chart 在一个集群的一个命名空间里的一次安装。
 *
 * 部署沿用 ADR-0002 的链路：每次部署把当时的 chart 版本和 values 存成一条 Release
 * （appId 是应用的 key，profile 固定为 default），再走 createDeployment。
 * 这样下发、状态上报、日志、服务操作、Secret 都不用另写一套。
 */

/** 应用只有一套配置，沿用旧模型时 profile 固定用这个名字 */
export const APP_PROFILE = "default";
/** 还没部署过时用来定位目标（录 Secret 要用）的占位版本 */
const DRAFT_VERSION = "draft";

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const ID_SUFFIX_LENGTH = 6;
const APP_ID_PATTERN = /^app_[a-z0-9]{6}$/;
const CHART_REF_PATTERN = /^oci:\/\/[\w.\-:/]+$/;
/** OCI 标签最长 128 个字符 */
export const CHART_VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,127}$/;
/** release 名就是名称，helm 限制 53 个字符 */
export const MAX_NAME_LENGTH = 53;
const MAX_VALUES_LENGTH = 200_000;
const CHART_VALUES_TIMEOUT_MS = 30_000;

export function newAppId(): string {
  let suffix = "";
  for (let index = 0; index < ID_SUFFIX_LENGTH; index += 1) {
    suffix += ID_ALPHABET[randomInt(ID_ALPHABET.length)];
  }
  return `app_${suffix}`;
}

/** 内部标识：协议和集群里的标签不允许下划线 */
export const appKey = (id: string) => id.replace("_", "-");

export const appTargetRef = (app: {
  key: string;
  environmentId: string;
}): TargetRef => ({
  appId: app.key,
  environmentId: app.environmentId,
  profile: APP_PROFILE,
});

export type AppStatus =
  | "not-deployed"
  | "deploying"
  | "running"
  | "not-ready"
  | "failed"
  | "uninstalled"
  | "unknown";

export type AppOperation = {
  id: string;
  action: "deploy" | "uninstall";
  status: DeploymentStatusValue;
  chartVersion: string | null;
  /** 这次部署的配置编号（r1、r2……） */
  revision: string;
  error: string | null;
  operator: string | null;
  /** CI 发起的部署：来源和这次改了哪些键 */
  source: DeploySource | null;
  changes: ValuesChange[];
  createdAt: string;
  finishedAt: string | null;
};

/** CI 报来的来源，只作附注（cyclops 不校验） */
export type DeploySource = {
  repository: string;
  sha?: string;
  ref?: string;
  runUrl?: string;
};

export type AppSummary = {
  externallyManaged: boolean;
  deletionError: string | null;
  deleting: boolean;
  cleanupFinished: boolean;
  id: string;
  key: string;
  name: string;
  environmentId: string;
  namespace: string;
  release: string;
  chartRef: string;
  /** chart 地址的最后一段 */
  chartName: string;
  /** 当前在跑的 chart 版本：最近一次成功部署的版本 */
  chartVersion: string | null;
  status: AppStatus;
  /** 部署失败等情况的说明 */
  statusNote: string | null;
  live: Snapshot | null;
  liveAt: string | null;
  lastOperation: AppOperation | null;
  /** 绑定的代码库；界面上建的为空 */
  repository: string | null;
  /** 最近一次因为代码库不一致被拦下的部署 */
  blocked: BlockedDeploy | null;
  createdBy: string | null;
  createdAt: string;
};

/** 被拦下的部署：来源、时间、发起的令牌 */
export type BlockedDeploy = {
  repository: string;
  sha: string | null;
  ref: string | null;
  runUrl: string | null;
  operator: string;
  at: string;
};

export type AppDetail = AppSummary & {
  values: string;
  valuesUpdatedBy: string | null;
  valuesUpdatedAt: string | null;
  target: Target;
};

type DeploymentWithRelease = Deployment & { release: Release };

const STATUS_VALUES: Record<DeploymentStatus, DeploymentStatusValue> = {
  [DeploymentStatus.PENDING]: "pending",
  [DeploymentStatus.SUCCEEDED]: "succeeded",
  [DeploymentStatus.FAILED]: "failed",
  [DeploymentStatus.TIMEOUT]: "timeout",
};

function toOperation(deployment: DeploymentWithRelease): AppOperation {
  const manifest = deployment.release.manifest as Partial<ReleaseManifest>;
  return {
    id: deployment.id,
    action:
      deployment.action === DeploymentAction.DEPLOY ? "deploy" : "uninstall",
    status: STATUS_VALUES[deployment.status],
    chartVersion: deployment.release.chartVersion,
    revision: deployment.release.version,
    error: deployment.error,
    operator: deployment.operator,
    source: manifest.source ?? null,
    changes: manifest.changes ?? [],
    createdAt: deployment.createdAt.toISOString(),
    finishedAt: deployment.finishedAt?.toISOString() ?? null,
  };
}

function chartNameOf(chartRef: string): string {
  return chartRef.split("/").at(-1) ?? chartRef;
}

/** values 的 YAML 必须是一个对象（或者空） */
export function parseValues(text: string): Record<string, unknown> {
  if (text.length > MAX_VALUES_LENGTH) {
    throw new AppInvalidError("Helm values 太长");
  }
  if (text.trim() === "") {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = parseYaml(text);
  } catch (error) {
    throw new AppInvalidError(
      `Helm values 不是合法的 YAML：${error instanceof Error ? error.message.split("\n")[0] : ""}`
    );
  }
  if (parsed === null || parsed === undefined) {
    return {};
  }
  if (typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new AppInvalidError("Helm values 的最外层必须是键值对");
  }
  return parsed as Record<string, unknown>;
}

export function deriveStatus(
  last: Pick<Deployment, "status" | "action" | "error"> | undefined,
  live: Snapshot | null,
  online: boolean
): { status: AppStatus; note: string | null } {
  if (!last) {
    return { status: "not-deployed", note: null };
  }
  if (last.status === DeploymentStatus.PENDING) {
    return { status: "deploying", note: null };
  }
  const uninstall = last.action === DeploymentAction.UNINSTALL;
  if (last.status !== DeploymentStatus.SUCCEEDED) {
    return {
      status: "failed",
      note: last.error ?? (uninstall ? "卸载失败" : "部署失败"),
    };
  }
  if (uninstall) {
    return { status: "uninstalled", note: null };
  }
  if (!live) {
    return {
      status: "unknown",
      note: online
        ? "agent 在线，应用状态尚未上报或已过期，正在重新查询"
        : "集群 agent 离线，暂时无法获取应用状态",
    };
  }
  if (!live.installed) {
    return { status: "uninstalled", note: "agent 已确认集群中未安装此应用" };
  }
  return { status: isReady(live) ? "running" : "not-ready", note: null };
}

export async function summarize(apps: App[]): Promise<AppSummary[]> {
  if (apps.length === 0) {
    return [];
  }
  const keys = apps.map((app) => app.key);
  const [targets, operations, observed] = await Promise.all([
    listDeploymentTargets({ profile: APP_PROFILE }),
    db.deployment.findMany({
      where: { appId: { in: keys } },
      include: { release: true },
      orderBy: { createdAt: "desc" },
    }),
    loadObservedStates(apps),
  ]);
  const liveByKey = new Map<string, ObservedState>(
    targets.map((target) => [target.appId, target])
  );
  for (const [key, state] of observed) {
    liveByKey.set(key, state);
  }
  return apps.map((app) => {
    const own = operations.filter((item) => item.appId === app.key);
    const last = own[0];
    const deployed = own.find(
      (item) =>
        item.action === DeploymentAction.DEPLOY &&
        item.status === DeploymentStatus.SUCCEEDED
    );
    const target = liveByKey.get(app.key);
    const live = target?.live ?? null;
    const { status, note } = app.externallyManaged
      ? observedStatus(live, target?.online ?? false)
      : deriveStatus(last, live, target?.online ?? false);
    return {
      externallyManaged: app.externallyManaged,
      id: app.id,
      key: app.key,
      name: app.name,
      environmentId: app.environmentId,
      namespace: app.namespace,
      release: app.release,
      chartRef: app.chartRef,
      chartName: chartNameOf(app.chartRef),
      chartVersion: app.externallyManaged
        ? (live?.chartVersion ?? null)
        : (deployed?.release.chartVersion ?? null),
      status,
      statusNote: app.deletionError ?? note,
      live,
      liveAt: target?.liveAt ?? null,
      lastOperation: last ? toOperation(last) : null,
      repository: app.repository,
      blocked: (app.blockedDeploy as BlockedDeploy | null) ?? null,
      createdBy: app.createdBy,
      deletionError: app.deletionError,
      deleting: Boolean(app.deletionStartedAt),
      cleanupFinished: Boolean(app.deletionFinishedAt),
      createdAt: app.createdAt.toISOString(),
    };
  });
}

/** 应用管理：这个账号能用的命名空间里的全部应用 */
export async function listApps(viewer: Viewer): Promise<AppSummary[]> {
  if (viewer.isAdmin) {
    // 管理员能看到所有命名空间里的应用
    return summarize(
      await db.app.findMany({
        orderBy: [{ environmentId: "asc" }, { createdAt: "asc" }],
      })
    );
  }
  const namespaces = await listUsableNamespaces(viewer);
  if (namespaces.length === 0) {
    return [];
  }
  const apps = await db.app.findMany({
    where: {
      OR: namespaces.map((item) => ({
        environmentId: item.environmentId,
        namespace: item.name,
      })),
    },
    orderBy: { createdAt: "asc" },
  });
  return summarize(apps);
}

/** 集群页「应用」：这个集群上的全部应用，只有管理员能看 */
export async function listClusterApps(
  viewer: Viewer,
  environmentId: string
): Promise<AppSummary[]> {
  if (!viewer.isAdmin) {
    return [];
  }
  const apps = await db.app.findMany({
    where: { environmentId },
    orderBy: [{ namespace: "asc" }, { createdAt: "asc" }],
  });
  return summarize(apps);
}

export async function loadApp(viewer: Viewer, id: string): Promise<App> {
  const app = await db.app.findUnique({ where: { id } });
  if (!app) {
    throw new AppNotFoundError();
  }
  if (!viewer.isAdmin) {
    try {
      await assertNamespaceAccess(viewer, app.environmentId, app.namespace);
    } catch {
      // 不区分「不存在」和「没权限」，不泄露别人命名空间里有什么
      throw new AppNotFoundError();
    }
  }
  return app;
}

export async function getApp(viewer: Viewer, id: string): Promise<AppDetail> {
  const app = await loadApp(viewer, id);
  const [summary] = await summarize([app]);
  if (!summary) {
    throw new AppNotFoundError();
  }
  return {
    ...summary,
    values: app.values,
    valuesUpdatedBy: app.valuesUpdatedBy,
    valuesUpdatedAt: app.valuesUpdatedAt?.toISOString() ?? null,
    target: { type: "helm", release: app.release, namespace: app.namespace },
  };
}

const createSchema = z.object({
  id: z.string().regex(APP_ID_PATTERN, "应用 id 不合法"),
  name: nameSchema.max(MAX_NAME_LENGTH, `名称最多 ${MAX_NAME_LENGTH} 个字符`),
  chartRef: z
    .string()
    .regex(CHART_REF_PATTERN, "chart 地址必须以 oci:// 开头")
    .max(300),
  environmentId: nameSchema,
  namespace: nameSchema,
  values: z.string().max(MAX_VALUES_LENGTH).default(""),
  /** 首次部署的 chart 版本；不填只创建不部署 */
  chartVersion: z
    .string()
    .regex(CHART_VERSION_PATTERN, "版本号不合法")
    .optional(),
});

function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AppInvalidError(parsed.error.issues[0]?.message ?? "内容不合法");
  }
  return parsed.data;
}

type ReleaseManifest = {
  type: "helm";
  id: string;
  name: string;
  services: [];
  variables: Record<string, never>;
  secrets: string[];
  /** 这次部署用的 values 原文，回滚时写回应用 */
  valuesYaml: string;
  /** CI 发起时的来源和改了哪些键 */
  source?: DeploySource;
  changes?: ValuesChange[];
};

type AppForRelease = Pick<
  App,
  | "key"
  | "name"
  | "environmentId"
  | "namespace"
  | "release"
  | "chartRef"
  | "values"
>;

async function releaseFields(
  app: AppForRelease,
  chartVersion: string | null,
  extra: Pick<ReleaseManifest, "source" | "changes"> = {}
) {
  const secrets = await db.targetSecret.findMany({
    where: appTargetRef(app),
    select: { name: true },
    orderBy: { name: "asc" },
  });
  const manifest: ReleaseManifest = {
    type: "helm",
    id: app.key,
    name: app.name,
    services: [],
    variables: {},
    secrets: secrets.map((item) => item.name),
    valuesYaml: app.values,
    ...extra,
  };
  return {
    type: DeployType.HELM,
    name: app.name,
    manifest: manifest as Prisma.InputJsonValue,
    chartRef: app.chartRef,
    chartVersion,
    values: parseValues(app.values) as Prisma.InputJsonValue,
    profiles: {
      [APP_PROFILE]: {
        release: app.release,
        namespace: app.namespace,
        values: {},
      },
    } as Prisma.InputJsonValue,
  };
}

/** 占位版本：让 Secret 在第一次部署之前就能定位到目标 */
export async function writeDraftRelease(app: AppForRelease): Promise<void> {
  const fields = await releaseFields(app, null);
  await db.release.upsert({
    where: { appId_version: { appId: app.key, version: DRAFT_VERSION } },
    create: { appId: app.key, version: DRAFT_VERSION, ...fields },
    update: fields,
  });
}

const REVISION_ATTEMPTS = 3;

/**
 * 新写一条部署用的版本 r<N+1>。用 create 而不是 upsert：并发时撞号就重取，
 * 不会改写另一次正在部署的那条记录。
 */
export async function writeRevision(
  app: AppForRelease,
  chartVersion: string,
  extra: Pick<ReleaseManifest, "source" | "changes"> = {}
): Promise<Release> {
  const fields = await releaseFields(app, chartVersion, extra);
  for (let attempt = 1; ; attempt += 1) {
    const count = await db.release.count({
      where: { appId: app.key, version: { not: DRAFT_VERSION } },
    });
    try {
      return await db.release.create({
        data: { appId: app.key, version: `r${count + 1}`, ...fields },
      });
    } catch (error) {
      const duplicate = (error as { code?: string } | null)?.code === "P2002";
      if (!duplicate || attempt >= REVISION_ATTEMPTS) {
        throw error;
      }
    }
  }
}

/** 这个应用有没有进行中的部署：有就先拒绝，什么都不写 */
export async function assertNoPendingDeployment(app: {
  key: string;
}): Promise<void> {
  await assertAppNotDeleting(app.key);
  const pending = await db.deployment.findFirst({
    where: {
      appId: app.key,
      profile: APP_PROFILE,
      status: DeploymentStatus.PENDING,
    },
  });
  if (pending) {
    throw new DeploymentInProgressError();
  }
}

/** 下发失败时删掉刚写的版本，避免留下一条没有部署记录的版本 */
export async function dispatchRevision(
  app: App,
  release: Release,
  operator: string
): Promise<Deployment> {
  try {
    const deployment = await createDeployment({
      ...appTargetRef(app),
      version: release.version,
      operator,
    });
    return await db.deployment.findUniqueOrThrow({
      where: { id: deployment.id },
    });
  } catch (error) {
    // 下发失败：撤掉刚写的版本号；撤不掉也不影响把原错误抛出去
    await db.release
      .delete({ where: { id: release.id } })
      .catch((cleanup: unknown) => cleanup);
    throw error;
  }
}

/** 名称和 release 名在一个集群的一个命名空间里都要唯一 */
export async function assertNameAvailable(input: {
  environmentId: string;
  namespace: string;
  name: string;
}): Promise<void> {
  const taken = await db.app.findFirst({
    where: {
      environmentId: input.environmentId,
      namespace: input.namespace,
      OR: [{ name: input.name }, { release: input.name }],
    },
  });
  if (taken) {
    throw new AppInvalidError(
      `命名空间 ${input.namespace} 里已经有叫 ${input.name} 的应用`
    );
  }
}

/** 创建应用。id 由调用方先用 newAppId 生成（创建页要先把它显示出来） */
export async function createApp(
  viewer: Viewer,
  input: unknown
): Promise<AppDetail> {
  const data = parseInput(createSchema, input);
  parseValues(data.values);
  await getEnvironmentOrThrow(data.environmentId);
  await assertNamespaceAccess(viewer, data.environmentId, data.namespace);

  if (await db.app.findUnique({ where: { id: data.id } })) {
    throw new AppInvalidError("这个应用 id 已经被用了，请刷新页面重试");
  }
  await assertNameAvailable(data);
  const app = await db.app.create({
    data: {
      id: data.id,
      key: appKey(data.id),
      name: data.name,
      environmentId: data.environmentId,
      namespace: data.namespace,
      release: data.name,
      chartRef: data.chartRef,
      values: data.values,
      valuesUpdatedBy: viewer.username,
      valuesUpdatedAt: new Date(),
      createdBy: viewer.username,
    },
  });
  await writeDraftRelease(app);
  await audit("app", app.id, "create", viewer.username);
  return getApp(viewer, app.id);
}

/** Register an existing release for observation without adopting it or inventing deployment history. */
export async function registerExternalApp(
  viewer: Viewer,
  input: unknown
): Promise<AppDetail> {
  if (!viewer.isAdmin) {
    throw new AppInvalidError("只有管理员能登记外部管理应用");
  }
  const data = parseInput(createSchema, input);
  await getEnvironmentOrThrow(data.environmentId);
  await assertNameAvailable(data);
  const app = await db.app.create({
    data: {
      id: data.id,
      key: appKey(data.id),
      name: data.name,
      namespace: data.namespace,
      environmentId: data.environmentId,
      release: data.name,
      chartRef: data.chartRef,
      externallyManaged: true,
      createdBy: viewer.username,
    },
  });
  await audit("app", app.id, "create", viewer.username);
  return getApp(viewer, app.id);
}

/** 保存 Helm values。只改记录，下次部署生效 */
export async function updateAppValues(
  viewer: Viewer,
  id: string,
  values: string,
  /** 打开编辑器时看到的 valuesUpdatedAt；期间被 CI 或别人改过就拒绝保存 */
  expectedUpdatedAt?: string | null
): Promise<void> {
  const app = await loadApp(viewer, id);
  await assertAppNotDeleting(app.key);
  parseValues(values);
  const { count } = await db.app.updateMany({
    where: {
      id: app.id,
      ...(expectedUpdatedAt !== undefined && {
        valuesUpdatedAt: expectedUpdatedAt ? new Date(expectedUpdatedAt) : null,
      }),
    },
    data: {
      values,
      valuesUpdatedBy: viewer.username,
      valuesUpdatedAt: new Date(),
    },
  });
  if (count === 0) {
    throw new AppInvalidError(
      "配置已经被 CI 或别人修改过，请刷新页面看到最新的内容后再改"
    );
  }
  await audit("app-values", app.id, "update", viewer.username);
}

/** 应用的 chart 地址只能在没有部署着的时候改 */
export async function updateAppChart(
  viewer: Viewer,
  id: string,
  chartRef: string
): Promise<void> {
  const app = await loadApp(viewer, id);
  await assertAppNotDeleting(app.key);
  if (!CHART_REF_PATTERN.test(chartRef)) {
    throw new AppInvalidError("chart 地址必须以 oci:// 开头");
  }
  await db.app.update({ where: { id: app.id }, data: { chartRef } });
  await audit("app", app.id, "update", viewer.username);
}

/** 用应用当前的 values 部署指定的 chart 版本；不指定版本时用当前在跑的版本 */
export async function deployApp(
  viewer: Viewer,
  id: string,
  chartVersion?: string
): Promise<AppOperation> {
  const app = await loadApp(viewer, id);
  let version = chartVersion;
  if (!version) {
    const [summary] = await summarize([app]);
    version = summary?.chartVersion ?? undefined;
  }
  if (!(version && CHART_VERSION_PATTERN.test(version))) {
    throw new AppInvalidError("请选择要部署的 chart 版本");
  }
  await assertNoPendingDeployment(app);
  const release = await writeRevision(app, version);
  const deployment = await dispatchRevision(app, release, viewer.username);
  return operationById(deployment.id);
}

export async function operationById(id: string): Promise<AppOperation> {
  const deployment = await db.deployment.findUniqueOrThrow({
    where: { id },
    include: { release: true },
  });
  return toOperation(deployment);
}

/** 回滚：按一条成功过的部署记录重新部署，并把应用的 values 改回当时的内容 */
export async function rollbackApp(
  viewer: Viewer,
  id: string,
  operationId: string
): Promise<AppOperation> {
  const app = await loadApp(viewer, id);
  const source = await db.deployment.findFirst({
    where: {
      id: operationId,
      appId: app.key,
      action: DeploymentAction.DEPLOY,
      status: DeploymentStatus.SUCCEEDED,
    },
    include: { release: true },
  });
  if (!source?.release.chartVersion) {
    throw new AppInvalidError("只能回滚到一次成功的部署");
  }
  await assertNoPendingDeployment(app);
  const valuesYaml = (source.release.manifest as Partial<ReleaseManifest>)
    .valuesYaml;
  const restored = await db.app.update({
    where: { id: app.id },
    data: {
      values: valuesYaml ?? app.values,
      valuesUpdatedBy: viewer.username,
      valuesUpdatedAt: new Date(),
    },
  });
  const release = await writeRevision(restored, source.release.chartVersion);
  const deployment = await dispatchRevision(restored, release, viewer.username);
  return operationById(deployment.id);
}

/** 卸载：删除集群里这个应用的资源，保留应用记录、操作记录和 Secret */
export async function uninstallApp(
  viewer: Viewer,
  id: string
): Promise<AppOperation> {
  const app = await loadApp(viewer, id);
  await assertAppNotDeleting(app.key);
  const deployment = await createDeployment({
    ...appTargetRef(app),
    action: "uninstall",
    operator: viewer.username,
  });
  return operationById(deployment.id);
}

/**
 * 删除应用：agent 确认所属资源清理完成后再删除记录，失败保留记录供重试。
 */
export async function deleteApp(viewer: Viewer, id: string): Promise<boolean> {
  const app = await loadApp(viewer, id);
  if (!(await startAppCleanup(app, viewer.username))) {
    return false;
  }
  await purgeApp(app);
  await audit("app", app.id, "delete", viewer.username);
  return true;
}

/**
 * 删掉应用记录和挂在它下面的东西。版本、操作记录（连同日志）、Secret 登记、变量覆盖和上报的状态
 * 都按应用的 key 挂着，和应用记录一起删，不然会留在库里再也没有入口能看到。集群里的东西这里不动。
 * 调用方负责先确认应用已经不在集群里。
 */
export { purgeApp } from "./app-cleanup";

export async function listAppOperations(
  viewer: Viewer,
  id: string
): Promise<AppOperation[]> {
  const app = await loadApp(viewer, id);
  const deployments = await db.deployment.findMany({
    where: { appId: app.key },
    include: { release: true },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return deployments.map(toOperation);
}

/** 有权限时返回定位这个应用用的三个字段，给日志、服务操作、Secret 这些沿用旧接口的地方用 */
export async function resolveAppRef(
  viewer: Viewer,
  id: string
): Promise<TargetRef> {
  return appTargetRef(await loadApp(viewer, id));
}

/**
 * 日志、服务操作、Secret 这些沿用旧接口的地方按 TargetRef 定位（appId 是应用的 key），
 * 应用管理页面和「用 .cyclops/ 发布的应用」页面共用。普通账号只能碰自己能用的命名空间里的应用；
 * 管理员什么都能碰，包括没有应用记录的 .cyclops/ 发布目标。
 * environmentId 不填（列出能放 Secret 的集群）时只看应用本身。
 */
export async function assertTargetAccess(
  viewer: Viewer,
  ref: Pick<TargetRef, "appId"> & Partial<Omit<TargetRef, "appId">>
): Promise<void> {
  if (viewer.isAdmin) {
    return;
  }
  const app = await db.app.findUnique({ where: { key: ref.appId } });
  const matches =
    app &&
    (ref.environmentId === undefined ||
      ref.environmentId === app.environmentId) &&
    (ref.profile === undefined || ref.profile === APP_PROFILE);
  if (!matches) {
    throw new TargetForbiddenError();
  }
  try {
    await assertNamespaceAccess(viewer, app.environmentId, app.namespace);
  } catch (error) {
    if (error instanceof NamespaceForbiddenError) {
      // 和「不存在」一样报，不泄露别人命名空间里有什么
      throw new TargetForbiddenError();
    }
    throw error;
  }
}

/** 部署记录（看部署日志）：按它所属的应用和集群检查，同 assertTargetAccess */
export async function assertDeploymentAccess(
  viewer: Viewer,
  deploymentId: string
): Promise<void> {
  if (viewer.isAdmin) {
    return;
  }
  const deployment = await db.deployment.findUnique({
    where: { id: deploymentId },
    select: { appId: true, environmentId: true, profile: true },
  });
  if (!deployment) {
    throw new TargetForbiddenError();
  }
  await assertTargetAccess(viewer, deployment);
}

const CHART_VERSIONS_TIMEOUT_MS = 8000;

/**
 * chart 在仓库里的版本，新的在前。由目标集群的 agent 去问仓库，用的是这个命名空间的仓库凭证，
 * 所以对任何 OCI 仓库都一样。读不到（集群不在线、agent 版本旧、仓库拒绝）返回空列表，
 * 界面上让人直接填版本号。
 */
export async function listChartVersions(
  viewer: Viewer,
  input: { environmentId: string; namespace: string; chartRef: string }
): Promise<string[]> {
  if (!chartLocation(input.chartRef)) {
    return [];
  }
  await assertNamespaceAccess(viewer, input.environmentId, input.namespace);
  const environment = await getEnvironmentOrThrow(input.environmentId);
  if (!isEnvironmentOnline(environment)) {
    return [];
  }
  try {
    await syncNamespaceRegistry(input.environmentId, input.namespace);
    const result = await requestAgent(
      input.environmentId,
      {
        action: "chart.versions",
        target: {
          type: "helm",
          release: "chart-versions",
          namespace: input.namespace,
        },
        chart: { ref: input.chartRef },
      },
      { timeoutMs: CHART_VERSIONS_TIMEOUT_MS }
    );
    return chartVersionsSchema.parse(JSON.parse(result.output ?? "[]"));
  } catch {
    return [];
  }
}

/** chart 自带的默认 values（YAML 原文），由目标集群的 agent 去读 */
export async function getChartDefaults(
  viewer: Viewer,
  input: {
    environmentId: string;
    namespace: string;
    chartRef: string;
    chartVersion?: string;
  }
): Promise<string> {
  if (!CHART_REF_PATTERN.test(input.chartRef)) {
    throw new AppInvalidError("chart 地址必须以 oci:// 开头");
  }
  await assertNamespaceAccess(viewer, input.environmentId, input.namespace);
  await syncNamespaceRegistry(input.environmentId, input.namespace);
  const result = await requestAgent(
    input.environmentId,
    {
      action: "chart.values",
      target: {
        type: "helm",
        release: "chart-values",
        namespace: input.namespace,
      },
      chart: {
        ref: input.chartRef,
        ...(input.chartVersion && { version: input.chartVersion }),
      },
    },
    { timeoutMs: CHART_VALUES_TIMEOUT_MS }
  );
  return result.output ?? "";
}

/** 被拦下的部署：允许那个代码库部署这个应用（改绑），之后原来的代码库会被拦下 */
export async function allowAppRepository(
  viewer: Viewer,
  id: string
): Promise<void> {
  const app = await loadApp(viewer, id);
  await assertAppNotDeleting(app.key);
  const blocked = app.blockedDeploy as BlockedDeploy | null;
  if (!blocked) {
    throw new AppInvalidError("没有被拦下的部署");
  }
  await db.app.update({
    where: { id: app.id },
    data: {
      repository: blocked.repository,
      // 换了代码库，上一次 CI 的 values 不能再当合并的基准
      ciValues: null,
      ciChartRef: null,
      blockedDeploy: Prisma.DbNull,
    },
  });
  await audit(
    "app-repository",
    `${app.id}:${blocked.repository}`,
    "update",
    viewer.username
  );
}

/** 忽略被拦下的部署：不改绑定，只清掉提醒 */
export async function dismissBlockedDeploy(
  viewer: Viewer,
  id: string
): Promise<void> {
  const app = await loadApp(viewer, id);
  await assertAppNotDeleting(app.key);
  await db.app.update({
    where: { id: app.id },
    data: { blockedDeploy: Prisma.DbNull },
  });
}

/** 解除代码库绑定：之后任何代码库的 CI 都会被拦下，直到有人在界面上允许 */
export async function unbindAppRepository(
  viewer: Viewer,
  id: string
): Promise<void> {
  const app = await loadApp(viewer, id);
  await assertAppNotDeleting(app.key);
  await db.app.update({
    where: { id: app.id },
    data: { repository: null, ciValues: null, ciChartRef: null },
  });
  await audit("app-repository", app.id, "delete", viewer.username);
}
