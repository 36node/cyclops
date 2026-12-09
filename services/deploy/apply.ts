import { nameSchema } from "@repo/agent-protocol";
import {
  type App,
  DeploymentAction,
  DeploymentStatus,
  db,
  type Prisma,
} from "@repo/db";
import z from "zod";

import {
  type AppStatus,
  assertNameAvailable,
  assertNoPendingDeployment,
  type BlockedDeploy,
  CHART_VERSION_PATTERN,
  type DeploySource,
  dispatchRevision,
  MAX_NAME_LENGTH,
  newAppId,
  purgeApp,
  summarize,
  appKey as toAppKey,
  writeDraftRelease,
  writeRevision,
} from "./app";
import { audit } from "./audit";
import { createDeployment } from "./deployment";
import {
  assertNamespacePatternSupport,
  getEnvironmentOrThrow,
} from "./environment";
import {
  AppInvalidError,
  AppNotFoundError,
  AppRepositoryMismatchError,
  NamespaceForbiddenError,
} from "./errors";
import {
  assertNamespaceAccess,
  personalNamespace,
  registerDerivedNamespace,
  removeDerivedNamespace,
  resolveDeployNamespace,
} from "./namespace";
import { tokenAllows } from "./namespace-rules";
import { type TokenActor, tokenOperator } from "./user-token";
import { mergeCiValues, parseSetPath, type ValuesChange } from "./values-merge";

/**
 * 应用仓库的 CI 按「集群 + 命名空间 + 名称」创建或更新应用并部署
 * （docs/plans/2026-12-07-ci-deploy-ui-apps.md 第 2、4、5 节）。
 */

const CHART_REF_PATTERN = /^oci:\/\/[\w.\-:/]+$/;
const REPOSITORY_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const MAX_VALUES_LENGTH = 200_000;
const MAX_SET_KEYS = 50;
const SAVE_ATTEMPTS = 3;
const STARTS_WITH_LETTER = /^[a-z]/;

const appName = nameSchema.refine(
  (name) => name.length <= MAX_NAME_LENGTH && STARTS_WITH_LETTER.test(name),
  `名称以小写字母开头，最多 ${MAX_NAME_LENGTH} 个字符`
);

const locatorSchema = z.object({
  cluster: nameSchema,
  /** 不填是令牌主人的个人命名空间 */
  namespace: nameSchema.optional(),
  name: appName,
  repository: z.string().regex(REPOSITORY_PATTERN, "代码库要写成 owner/name"),
});

const sourceSchema = z.object({
  sha: z.string().max(64).optional(),
  ref: z.string().max(255).optional(),
  runUrl: z.url().max(500).optional(),
});

export const applySchema = locatorSchema.extend({
  chartRef: z
    .string()
    .regex(CHART_REF_PATTERN, "chart 地址必须以 oci:// 开头")
    .max(300)
    .optional(),
  chartVersion: z
    .string()
    .regex(CHART_VERSION_PATTERN, "chart 版本号不合法")
    .optional(),
  values: z.string().max(MAX_VALUES_LENGTH).optional(),
  set: z
    .record(z.string(), z.string().max(1000))
    .refine((set) => Object.keys(set).length <= MAX_SET_KEYS, "set 的键太多")
    .refine(
      (set) => Object.keys(set).every((key) => parseSetPath(key) !== null),
      "set 的路径用 . 分隔，不能有空段和空白"
    )
    .optional(),
  source: sourceSchema.optional(),
  /** create-only：只创建或更新应用记录，不部署（先录 Secret 再部署时用） */
  mode: z.enum(["deploy", "create-only"]).default("deploy"),
});

export const removeSchema = locatorSchema.extend({
  /**
   * 删掉应用后连命名空间一起删（ADR-0011）：只对从模式派生、而且里面没有别的应用的命名空间生效，
   * 其他情况保留命名空间。删除是两段式，两次调用都带上，在应用已卸载的那一次执行
   */
  deleteNamespace: z.boolean().default(false),
});

export type ApplyResult = {
  /** deployed：已下发；unchanged：和在跑的一样，没有部署；saved：只保存了应用（create-only） */
  status: "deployed" | "unchanged" | "saved";
  created: boolean;
  app: {
    id: string;
    name: string;
    cluster: string;
    namespace: string;
    release: string;
  };
  deploymentId: string | null;
  revision: string | null;
  chartVersion: string | null;
  changes: ValuesChange[];
};

export type RemoveResult = {
  /** uninstalling：已下发卸载，等它结束后再调一次删除记录；deleted：已删除；not-found：没有这个应用 */
  status: "uninstalling" | "deleted" | "not-found";
  deploymentId: string | null;
  /** 带了 deleteNamespace 时命名空间的结果：deleted 已删；kept 不是派生的或者还有别的应用。没带为 null */
  namespace: "deleted" | "kept" | null;
};

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new AppInvalidError(
      `${issue?.path.join(".") ?? ""} ${issue?.message ?? "内容不合法"}`.trim()
    );
  }
  return parsed.data;
}

type Location = {
  environmentId: string;
  namespace: string;
  /** false：落在模式里、还没登记（第一次创建应用时登记） */
  registered: boolean;
  /** 从哪个模式派生（前缀）；不是派生的为 null */
  prefix: string | null;
};

/** 令牌的命名空间范围 + 账号此刻的权限，都满足才放行。这里不登记派生的命名空间 */
async function locate(
  actor: TokenActor,
  input: z.infer<typeof locatorSchema>
): Promise<Location> {
  const namespace = input.namespace ?? personalNamespace(actor.viewer.username);
  if (!tokenAllows(actor.namespaces, input.cluster, namespace)) {
    throw new NamespaceForbiddenError(
      `令牌「${actor.tokenName}」不能用 ${input.cluster}/${namespace}`
    );
  }
  const environment = await getEnvironmentOrThrow(input.cluster);
  const { registered, prefix } = await resolveDeployNamespace(
    actor.viewer,
    input.cluster,
    namespace
  );
  if (prefix) {
    // 旧 agent 会忽略模板，应用少了 Secrets 也照样部署：在这里拦住
    assertNamespacePatternSupport(environment);
  }
  await db.userToken.update({
    where: { id: actor.tokenId },
    data: { lastUsedFrom: input.repository },
  });
  return { environmentId: input.cluster, namespace, registered, prefix };
}

const findByName = (where: {
  environmentId: string;
  namespace: string;
  name: string;
}) => db.app.findFirst({ where });

/** 代码库不一致：记下来、提醒，拒绝这次部署 */
async function block(
  app: App,
  actor: TokenActor,
  repository: string,
  source: z.infer<typeof sourceSchema> | undefined
): Promise<never> {
  const blocked: BlockedDeploy = {
    repository,
    sha: source?.sha ?? null,
    ref: source?.ref ?? null,
    runUrl: source?.runUrl ?? null,
    operator: tokenOperator(actor),
    at: new Date().toISOString(),
  };
  await db.app.update({
    where: { id: app.id },
    data: { blockedDeploy: blocked as Prisma.InputJsonValue },
  });
  const where = `${app.namespace}/${app.name}`;
  throw new AppRepositoryMismatchError(
    app.repository
      ? `${where} 绑定的代码库是 ${app.repository}，这次来自 ${repository}，已拦下。到 cyclops 的应用页选择「允许这个代码库部署」，或者换一个名称`
      : `${where} 是在界面上创建的，还没有绑定代码库，已拦下。到 cyclops 的应用页选择「允许 ${repository} 部署」`
  );
}

function appInfo(app: App): ApplyResult["app"] {
  return {
    id: app.id,
    name: app.name,
    cluster: app.environmentId,
    namespace: app.namespace,
    release: app.release,
  };
}

const isDuplicate = (error: unknown) =>
  (error as { code?: string } | null)?.code === "P2002";

async function createFromCi(
  actor: TokenActor,
  input: z.infer<typeof applySchema>,
  where: { environmentId: string; namespace: string; name: string },
  located: Location
): Promise<{ app: App; changes: ValuesChange[] }> {
  if (!input.chartRef) {
    throw new AppInvalidError(
      `${where.namespace}/${where.name} 还不存在，第一次部署要给出 chart 地址`
    );
  }
  await assertNameAvailable(where);
  if (!located.registered && located.prefix) {
    await registerDerivedNamespace({
      environmentId: where.environmentId,
      namespace: where.namespace,
      prefix: located.prefix,
      operator: tokenOperator(actor),
    });
  }
  // 以仓库的原文为起点（保留注释和格式），只套 set
  const merged = mergeCiValues({
    current: input.values ?? "",
    base: input.values ?? null,
    incoming: input.values ?? null,
    set: input.set,
  });
  const operator = tokenOperator(actor);
  const id = newAppId();
  const app = await db.app.create({
    data: {
      id,
      key: toAppKey(id),
      name: where.name,
      environmentId: where.environmentId,
      namespace: where.namespace,
      release: where.name,
      chartRef: input.chartRef,
      values: merged.text,
      valuesUpdatedBy: operator,
      valuesUpdatedAt: new Date(),
      createdBy: operator,
      repository: input.repository,
      ciValues: input.values ?? null,
      ciChartRef: input.chartRef,
    },
  });
  await writeDraftRelease(app);
  await audit("app", app.id, "create", operator);
  return { app, changes: merged.changes };
}

type Plan = {
  values: string;
  chartRef: string;
  changes: ValuesChange[];
};

/** 在应用当前的内容上合并这次 CI 带来的改动 */
function planUpdate(app: App, input: z.infer<typeof applySchema>): Plan {
  const merged = mergeCiValues({
    current: app.values,
    base: app.ciValues,
    incoming: input.values ?? null,
    set: input.set,
  });
  const chartChanged =
    input.chartRef !== undefined && input.chartRef !== app.ciChartRef;
  return {
    values: merged.text,
    chartRef: chartChanged && input.chartRef ? input.chartRef : app.chartRef,
    changes: merged.changes,
  };
}

/**
 * 把合并结果写回应用。按 valuesUpdatedAt 比较后写入：期间界面上有人保存过，
 * 就在最新的内容上重新合并（CI 只改明确的键，重套是对的）。
 */
async function saveMerged(
  app: App,
  input: z.infer<typeof applySchema>,
  operator: string
): Promise<void> {
  let current = app;
  for (let attempt = 1; attempt <= SAVE_ATTEMPTS; attempt += 1) {
    const plan = planUpdate(current, input);
    const { count } = await db.app.updateMany({
      where: { id: current.id, valuesUpdatedAt: current.valuesUpdatedAt },
      data: {
        values: plan.values,
        chartRef: plan.chartRef,
        ...(input.values !== undefined && { ciValues: input.values }),
        ...(input.chartRef !== undefined && { ciChartRef: input.chartRef }),
        ...(plan.values !== current.values && {
          valuesUpdatedBy: operator,
          valuesUpdatedAt: new Date(),
        }),
      },
    });
    if (count > 0) {
      return;
    }
    const reloaded = await db.app.findUnique({ where: { id: current.id } });
    if (!reloaded) {
      throw new AppNotFoundError();
    }
    current = reloaded;
  }
  throw new AppInvalidError("应用的配置一直在被修改，请稍后重试");
}

/** 最近一次操作是不是「用同样的 chart 和 values 部署成功」 */
async function isUnchanged(
  app: App,
  plan: Plan,
  chartVersion: string
): Promise<boolean> {
  const last = await db.deployment.findFirst({
    where: { appId: app.key },
    include: { release: true },
    orderBy: { createdAt: "desc" },
  });
  if (
    !last ||
    last.action !== DeploymentAction.DEPLOY ||
    last.status !== DeploymentStatus.SUCCEEDED
  ) {
    return false;
  }
  const manifest = last.release.manifest as { valuesYaml?: string };
  return (
    last.release.chartVersion === chartVersion &&
    last.release.chartRef === plan.chartRef &&
    manifest.valuesYaml === plan.values
  );
}

async function runningChartVersion(app: App): Promise<string | null> {
  const [summary] = await summarize([app]);
  return summary?.chartVersion ?? null;
}

type Located = {
  app: App;
  created: boolean;
  /** 新建时合并出来的改动（新建的应用不再合并一遍） */
  createdChanges: ValuesChange[];
};

/** 按名称找到应用，不存在就创建；代码库对不上就拦下 */
async function findOrCreate(
  actor: TokenActor,
  input: z.infer<typeof applySchema>,
  where: { environmentId: string; namespace: string; name: string },
  located: Location
): Promise<Located> {
  const existing = await findByName(where);
  if (existing) {
    if (existing.repository !== input.repository) {
      await block(existing, actor, input.repository, input.source);
    }
    return { app: existing, created: false, createdChanges: [] };
  }
  try {
    const { app, changes } = await createFromCi(actor, input, where, located);
    return { app, created: true, createdChanges: changes };
  } catch (error) {
    // 同名的并发创建：后到的按「已存在」处理
    const raced = isDuplicate(error) ? await findByName(where) : null;
    if (!raced) {
      throw error;
    }
    if (raced.repository !== input.repository) {
      await block(raced, actor, input.repository, input.source);
    }
    return { app: raced, created: false, createdChanges: [] };
  }
}

export async function applyApp(
  actor: TokenActor,
  rawInput: unknown
): Promise<ApplyResult> {
  const input = parse(applySchema, rawInput);
  const located = await locate(actor, input);
  const { environmentId, namespace } = located;
  const operator = tokenOperator(actor);
  const { app, created, createdChanges } = await findOrCreate(
    actor,
    input,
    { environmentId, namespace, name: input.name },
    located
  );

  const plan: Plan = created
    ? { values: app.values, chartRef: app.chartRef, changes: createdChanges }
    : planUpdate(app, input);
  const chartVersion = input.chartVersion ?? (await runningChartVersion(app));
  const outcome = (
    status: ApplyResult["status"],
    dispatched?: { id: string; revision: string }
  ): ApplyResult => ({
    status,
    created,
    app: appInfo(app),
    deploymentId: dispatched?.id ?? null,
    revision: dispatched?.revision ?? null,
    chartVersion,
    changes: plan.changes,
  });
  // 新建的应用已经是合并后的内容；已有的应用在这里写回（含这次 CI 的基准）
  const save = () =>
    created ? Promise.resolve() : saveMerged(app, input, operator);

  if (input.mode === "create-only") {
    await save();
    return outcome("saved");
  }
  if (!chartVersion) {
    throw new AppInvalidError(
      `${namespace}/${input.name} 还没有成功部署过，要给出 chart 版本`
    );
  }
  if (!created && (await isUnchanged(app, plan, chartVersion))) {
    await save();
    return outcome("unchanged");
  }

  await assertNoPendingDeployment(app);
  const candidate: App = {
    ...app,
    values: plan.values,
    chartRef: plan.chartRef,
  };
  const source: DeploySource = {
    repository: input.repository,
    ...input.source,
  };
  const release = await writeRevision(candidate, chartVersion, {
    source,
    changes: plan.changes,
  });
  const deployment = await dispatchRevision(candidate, release, operator);
  await save();
  return outcome("deployed", { id: deployment.id, revision: release.version });
}

const REMOVABLE: AppStatus[] = ["not-deployed", "uninstalled"];

/**
 * 应用删掉（或本来就不在）之后，派生的命名空间里没有别的应用时连命名空间一起删。
 * 先删集群里的，再删记录：agent 失败时什么都不动，CI 重跑能接着来
 */
async function cleanupNamespace(
  located: Location,
  appId: string | null,
  operator: string
): Promise<"deleted" | "kept"> {
  if (!located.prefix) {
    return "kept";
  }
  const others = await db.app.count({
    where: {
      environmentId: located.environmentId,
      namespace: located.namespace,
      ...(appId && { id: { not: appId } }),
    },
  });
  if (others > 0) {
    return "kept";
  }
  await removeDerivedNamespace(
    located.environmentId,
    located.namespace,
    operator
  );
  return "deleted";
}

/**
 * CI 删除应用（PR 关闭时清理预览）：还装着就先卸载，返回 uninstalling，
 * 调用方等卸载结束后再调一次，这次删除记录（带 deleteNamespace 时也在这一次删命名空间）。
 */
export async function removeApp(
  actor: TokenActor,
  rawInput: unknown
): Promise<RemoveResult> {
  const input = parse(removeSchema, rawInput);
  const located = await locate(actor, input);
  const { environmentId, namespace } = located;
  const operator = tokenOperator(actor);
  const app = await findByName({ environmentId, namespace, name: input.name });
  if (!app) {
    // 上一次删了应用、命名空间没删成：这次补上
    return {
      status: "not-found",
      deploymentId: null,
      namespace: input.deleteNamespace
        ? await cleanupNamespace(located, null, operator)
        : null,
    };
  }
  if (app.repository !== input.repository) {
    await block(app, actor, input.repository, undefined);
  }
  const [summary] = await summarize([app]);
  if (summary && REMOVABLE.includes(summary.status)) {
    const namespaceOutcome = input.deleteNamespace
      ? await cleanupNamespace(located, app.id, operator)
      : null;
    await purgeApp(app);
    await audit("app", app.id, "delete", operator);
    return {
      status: "deleted",
      deploymentId: null,
      namespace: namespaceOutcome,
    };
  }
  await assertNoPendingDeployment(app);
  const deployment = await createDeployment({
    appId: app.key,
    environmentId: app.environmentId,
    profile: "default",
    action: "uninstall",
    operator,
  });
  return {
    status: "uninstalling",
    deploymentId: deployment.id,
    namespace: null,
  };
}

/** 令牌能不能看这个应用的部署记录（CI 轮询结果用） */
export async function assertTokenCanSeeApp(
  actor: TokenActor,
  key: string
): Promise<void> {
  const app = await db.app.findUnique({ where: { key } });
  if (!app) {
    throw new AppNotFoundError();
  }
  if (!tokenAllows(actor.namespaces, app.environmentId, app.namespace)) {
    throw new AppNotFoundError();
  }
  try {
    await assertNamespaceAccess(actor.viewer, app.environmentId, app.namespace);
  } catch {
    throw new AppNotFoundError();
  }
}

/** 这个 key 是不是界面上（或 CI 按名称）创建的应用：旧的 .cyclops/ 接口不能碰它们 */
export async function isUiAppKey(key: string): Promise<boolean> {
  return (await db.app.count({ where: { key } })) > 0;
}
