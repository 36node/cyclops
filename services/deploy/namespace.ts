import {
  nameSchema,
  namespaceTarget,
  parsePattern,
  patternName,
  TEMPLATE_TARGET_NAMESPACE,
} from "@repo/agent-protocol";
import { db } from "@repo/db";

import { audit } from "./audit";
import {
  assertNamespacePatternSupport,
  getEnvironmentOrThrow,
  isEnvironmentOnline,
} from "./environment";
import {
  EnvironmentOfflineError,
  NamespaceForbiddenError,
  NamespaceInvalidError,
} from "./errors";
import {
  findPrefix,
  MAX_DERIVED_NAMESPACES,
  prefixesOverlap,
} from "./namespace-rules";
import { requestAgent } from "./request";
import type { Viewer } from "./viewer";

/**
 * 命名空间是隔离和权限的单位（ADR-0004）：能用一个命名空间的账号，能看到并操作里面的全部应用。
 * 命名空间不分类型，都可以加多个账号（ADR-0013）。每个账号在每个集群有一个默认的 u-<账号>，
 * 第一次用到时登记、默认只有这个账号；其余的由管理员建，或者管理员第一次部署到那里时自动登记。
 * 管理员能用全部已登记的命名空间。
 * 这里只登记「谁能用」，K8s 里的 namespace 由 agent 在第一次部署或写 Secret 时创建。
 *
 * 命名空间模式（ADR-0011）：管理员登记「前缀*」和能用它的账号。账号第一次部署到一个匹配的、
 * 还没登记的命名空间时自动登记（派生的命名空间，pattern 记下前缀），能不能用跟着模式的账号走。
 */

const NAMESPACE_DELETE_TIMEOUT_MS = 30_000;

export type { Viewer } from "./viewer";

export type UsableNamespace = {
  environmentId: string;
  name: string;
  /** 从哪个模式派生（如「my-app-pr-*」）；不是派生的为 null */
  pattern: string | null;
  /** 集群的 agent 是否在线 */
  online: boolean;
};

/** 账号能用的模式：可以给它录模板、在令牌里勾选 */
export type UsablePattern = {
  environmentId: string;
  /** 前缀，如 my-app-pr- */
  prefix: string;
  /** 模式的写法，如「my-app-pr-*」 */
  pattern: string;
  online: boolean;
};

export type ClusterNamespaceSummary = {
  name: string;
  /** 能用它的账号；派生的命名空间是模式的账号 */
  accounts: string[];
  apps: number;
  pattern: string | null;
};

export type ClusterPatternSummary = {
  prefix: string;
  pattern: string;
  accounts: string[];
  /** 已派生的命名空间数 */
  namespaces: number;
  /** 模板里的共享 Secrets 和仓库凭证数：有模板时不能删模式 */
  templates: number;
};

const NON_NAME_CHARS = /[^a-z0-9-]+/g;
const EDGE_DASHES = /^-+|-+$/g;
const MAX_ACCOUNT_SLUG = 40;

/** 账号默认的命名空间：u-<账号>。账号里不能用在 K8s 名字里的字符换成 - */
export function personalNamespace(username: string): string {
  const slug = username
    .toLowerCase()
    .replace(NON_NAME_CHARS, "-")
    .replace(EDGE_DASHES, "")
    .slice(0, MAX_ACCOUNT_SLUG)
    .replace(EDGE_DASHES, "");
  if (!slug) {
    throw new NamespaceInvalidError("账号名不能用来生成命名空间");
  }
  return `u-${slug}`;
}

/** u- 开头的名字留给账号默认的命名空间，不能手动建，也不能由别人部署时登记 */
const RESERVED_PREFIX = "u-";

/** 这个账号能用的命名空间，按集群排列；管理员是全部。顺带把账号默认的命名空间登记上 */
export async function listUsableNamespaces(
  viewer: Viewer
): Promise<UsableNamespace[]> {
  const environments = await db.environment.findMany({
    where: { revokedAt: null },
    orderBy: { id: "asc" },
  });
  const personal = personalNamespace(viewer.username);
  await db.clusterNamespace.createMany({
    data: environments.map((environment) => ({
      environmentId: environment.id,
      name: personal,
      accounts: [viewer.username],
      createdBy: viewer.username,
    })),
    skipDuplicates: true,
  });
  const environmentIds = environments.map((environment) => environment.id);
  const patterns = await db.namespacePattern.findMany({
    where: {
      environmentId: { in: environmentIds },
      accounts: { has: viewer.username },
    },
  });
  const rows = await db.clusterNamespace.findMany({
    where: {
      environmentId: { in: environmentIds },
      ...(!viewer.isAdmin && {
        OR: [
          { accounts: { has: viewer.username } },
          // 派生的命名空间跟着模式的账号走
          ...patterns.map((pattern) => ({
            environmentId: pattern.environmentId,
            pattern: pattern.prefix,
          })),
        ],
      }),
    },
    orderBy: [{ environmentId: "asc" }, { name: "asc" }],
  });
  const online = new Map(
    environments.map((environment) => [
      environment.id,
      isEnvironmentOnline(environment),
    ])
  );
  return rows.map((row) => ({
    environmentId: row.environmentId,
    name: row.name,
    pattern: row.pattern ? patternName(row.pattern) : null,
    online: online.get(row.environmentId) ?? false,
  }));
}

/** 这个账号能用的模式 */
export async function listUsablePatterns(
  viewer: Viewer
): Promise<UsablePattern[]> {
  const environments = await db.environment.findMany({
    where: { revokedAt: null },
  });
  const online = new Map(
    environments.map((environment) => [
      environment.id,
      isEnvironmentOnline(environment),
    ])
  );
  const rows = await db.namespacePattern.findMany({
    where: {
      environmentId: { in: environments.map((environment) => environment.id) },
      accounts: { has: viewer.username },
    },
    orderBy: [{ environmentId: "asc" }, { prefix: "asc" }],
  });
  return rows.map((row) => ({
    environmentId: row.environmentId,
    prefix: row.prefix,
    pattern: patternName(row.prefix),
    online: online.get(row.environmentId) ?? false,
  }));
}

export async function assertPatternAccess(
  viewer: Viewer,
  environmentId: string,
  prefix: string
): Promise<void> {
  const row = await db.namespacePattern.findUnique({
    where: { environmentId_prefix: { environmentId, prefix } },
  });
  if (!row?.accounts.includes(viewer.username)) {
    throw new NamespaceForbiddenError(`你不能使用模式 ${patternName(prefix)}`);
  }
}

/** 部署时的命名空间：已经登记的，或者还没登记、但这个账号第一次部署时可以登记的 */
export type DeployNamespace = {
  /** false：还没登记，第一次在这里创建应用时用 registerNamespace 登记 */
  registered: boolean;
  /** 从哪个模式派生（前缀）；不是派生的为 null */
  prefix: string | null;
};

/**
 * 部署前判断账号能不能用这个命名空间。已登记的按登记算；没登记的，落在账号能用的模式里、
 * 或者账号是管理员时放行（u- 开头的除外，留给各账号默认的命名空间），由调用方在真要创建应用时
 * 调用 registerNamespace 登记。这里不登记：删除也走这里，不能把刚清掉的命名空间又登记回来
 */
export async function resolveDeployNamespace(
  viewer: Viewer,
  environmentId: string,
  namespace: string
): Promise<DeployNamespace> {
  const row = await db.clusterNamespace.findUnique({
    where: { environmentId_name: { environmentId, name: namespace } },
  });
  if (row || namespace === personalNamespace(viewer.username)) {
    await assertNamespaceAccess(viewer, environmentId, namespace);
    return { registered: true, prefix: row?.pattern ?? null };
  }
  const patterns = await db.namespacePattern.findMany({
    where: { environmentId },
  });
  const prefix = findPrefix(
    patterns
      .filter(
        (pattern) =>
          viewer.isAdmin || pattern.accounts.includes(viewer.username)
      )
      .map((pattern) => pattern.prefix),
    namespace
  );
  if (prefix) {
    return { registered: false, prefix };
  }
  if (viewer.isAdmin) {
    assertRegistrableName(namespace);
    return { registered: false, prefix: null };
  }
  throw new NamespaceForbiddenError();
}

/** 能不能登记成一个命名空间：合法的 K8s 名字，不占用 u- 前缀和模板的保留名 */
function assertRegistrableName(name: string): void {
  if (
    !nameSchema.safeParse(name).success ||
    name.startsWith(RESERVED_PREFIX) ||
    name === TEMPLATE_TARGET_NAMESPACE
  ) {
    throw new NamespaceInvalidError(
      `名称只能包含小写字母、数字和 -，并且不能以 ${RESERVED_PREFIX} 开头（留给各账号默认的命名空间），也不能是 ${TEMPLATE_TARGET_NAMESPACE}`
    );
  }
}

/**
 * 第一次部署到还没登记的命名空间时登记它。prefix 不为空时是派生的命名空间，每个模式有上限；
 * 为空时是管理员部署到新的命名空间，登记后只有管理员能用，要给别人用再到集群页加账号
 */
export async function registerNamespace(input: {
  environmentId: string;
  namespace: string;
  prefix: string | null;
  operator: string;
}): Promise<void> {
  const { environmentId, namespace, prefix, operator } = input;
  if (prefix) {
    const count = await db.clusterNamespace.count({
      where: { environmentId, pattern: prefix },
    });
    if (count >= MAX_DERIVED_NAMESPACES) {
      throw new NamespaceForbiddenError(
        `模式 ${patternName(prefix)} 已经有 ${count} 个命名空间（上限 ${MAX_DERIVED_NAMESPACES}），先清理已经关闭的 PR`
      );
    }
  }
  const { count: created } = await db.clusterNamespace.createMany({
    data: [
      {
        environmentId,
        name: namespace,
        accounts: [],
        pattern: prefix,
        createdBy: operator,
      },
    ],
    skipDuplicates: true,
  });
  if (created > 0) {
    await audit(
      "namespace",
      `${environmentId}/${namespace}`,
      "create",
      operator
    );
  }
}

/**
 * 让 agent 删掉集群里的命名空间，成功后再删登记和这个命名空间的 Secret 登记。
 * 只用于派生的命名空间；agent 还会再核一遍（管理标签、没有 release、不受保护）
 */
export async function removeDerivedNamespace(
  environmentId: string,
  namespace: string,
  operator: string
): Promise<void> {
  const environment = await getEnvironmentOrThrow(environmentId);
  assertNamespacePatternSupport(environment);
  if (!isEnvironmentOnline(environment)) {
    throw new EnvironmentOfflineError(`集群 ${environment.id} 的 agent 不在线`);
  }
  await requestAgent(
    environmentId,
    { action: "namespace.delete", target: namespaceTarget(namespace) },
    { timeoutMs: NAMESPACE_DELETE_TIMEOUT_MS }
  );
  await db.$transaction([
    db.namespaceSecret.deleteMany({ where: { environmentId, namespace } }),
    db.clusterNamespace.deleteMany({
      where: { environmentId, name: namespace },
    }),
  ]);
  await audit("namespace", `${environmentId}/${namespace}`, "delete", operator);
}

export async function assertNamespaceAccess(
  viewer: Viewer,
  environmentId: string,
  namespace: string
): Promise<void> {
  if (viewer.isAdmin) {
    // 管理员能用全部已登记的命名空间；自己默认的那个还没登记时由 listUsableNamespaces 登记
    const row = await db.clusterNamespace.findUnique({
      where: { environmentId_name: { environmentId, name: namespace } },
    });
    if (row) {
      return;
    }
  }
  const usable = await listUsableNamespaces(viewer);
  const allowed = usable.some(
    (item) => item.environmentId === environmentId && item.name === namespace
  );
  if (!allowed) {
    throw new NamespaceForbiddenError();
  }
}

function assertOps(viewer: Viewer): void {
  if (!viewer.isAdmin) {
    throw new NamespaceForbiddenError("只有管理员能管理命名空间");
  }
}

/** 集群页「命名空间」：这个集群里登记的命名空间、能用它的账号、里面的应用数 */
export async function listClusterNamespaces(
  viewer: Viewer,
  environmentId: string
): Promise<ClusterNamespaceSummary[]> {
  assertOps(viewer);
  const [rows, counts, patterns] = await Promise.all([
    db.clusterNamespace.findMany({
      where: { environmentId },
      orderBy: { name: "asc" },
    }),
    db.app.groupBy({
      by: ["namespace"],
      where: { environmentId },
      _count: { _all: true },
    }),
    db.namespacePattern.findMany({ where: { environmentId } }),
  ]);
  const appCount = new Map(
    counts.map((item) => [item.namespace, item._count._all])
  );
  const patternAccounts = new Map(
    patterns.map((pattern) => [pattern.prefix, pattern.accounts])
  );
  return rows.map((row) => ({
    name: row.name,
    accounts: row.pattern
      ? (patternAccounts.get(row.pattern) ?? [])
      : row.accounts,
    apps: appCount.get(row.name) ?? 0,
    pattern: row.pattern ? patternName(row.pattern) : null,
  }));
}

/** 集群页「命名空间」里的模式 */
export async function listClusterPatterns(
  viewer: Viewer,
  environmentId: string
): Promise<ClusterPatternSummary[]> {
  assertOps(viewer);
  const [rows, counts, templateCounts] = await Promise.all([
    db.namespacePattern.findMany({
      where: { environmentId },
      orderBy: { prefix: "asc" },
    }),
    db.clusterNamespace.groupBy({
      by: ["pattern"],
      where: { environmentId, pattern: { not: null } },
      _count: { _all: true },
    }),
    // 模板记在「前缀*」这个名字下（见 namespace-secret.ts）
    db.namespaceSecret.groupBy({
      by: ["namespace"],
      where: { environmentId, namespace: { endsWith: "*" } },
      _count: { _all: true },
    }),
  ]);
  const derived = new Map(
    counts.map((item) => [item.pattern, item._count._all])
  );
  const templates = new Map(
    templateCounts.map((item) => [item.namespace, item._count._all])
  );
  return rows.map((row) => ({
    prefix: row.prefix,
    pattern: patternName(row.prefix),
    accounts: row.accounts,
    namespaces: derived.get(row.prefix) ?? 0,
    templates: templates.get(patternName(row.prefix)) ?? 0,
  }));
}

function parsePatternOrThrow(pattern: string): string {
  const prefix = parsePattern(pattern.trim());
  if (!prefix) {
    throw new NamespaceInvalidError(
      "模式写成「前缀*」，前缀只能包含小写字母、数字和 -，以 - 结尾，至少 3 个字符"
    );
  }
  return prefix;
}

/** 登记一个模式（如 my-app-pr-*）。前缀不能占用 u-，不能和已有的模式互为前缀 */
export async function createNamespacePattern(
  viewer: Viewer,
  environmentId: string,
  pattern: string
): Promise<void> {
  assertOps(viewer);
  await getEnvironmentOrThrow(environmentId);
  const prefix = parsePatternOrThrow(pattern);
  if (prefix.startsWith(RESERVED_PREFIX)) {
    throw new NamespaceInvalidError(
      `模式不能以 ${RESERVED_PREFIX} 开头（留给各账号默认的命名空间）`
    );
  }
  const existing = await db.namespacePattern.findMany({
    where: { environmentId },
  });
  const overlap = existing.find((row) => prefixesOverlap(row.prefix, prefix));
  if (overlap) {
    throw new NamespaceInvalidError(
      `和已有的模式 ${patternName(overlap.prefix)} 重叠：同一个命名空间不能落在两个模式里`
    );
  }
  await db.namespacePattern.create({
    data: { environmentId, prefix, accounts: [], createdBy: viewer.username },
  });
  await audit(
    "namespace-pattern",
    `${environmentId}/${patternName(prefix)}`,
    "create",
    viewer.username
  );
}

/** 给模式加 / 减账号：派生的命名空间同时生效 */
export async function setPatternAccount(
  viewer: Viewer,
  input: {
    environmentId: string;
    pattern: string;
    account: string;
    allowed: boolean;
  }
): Promise<void> {
  assertOps(viewer);
  const prefix = parsePatternOrThrow(input.pattern);
  const account = input.account.trim();
  const where = {
    environmentId_prefix: { environmentId: input.environmentId, prefix },
  };
  const row = await db.namespacePattern.findUnique({ where });
  if (!(row && account)) {
    throw new NamespaceInvalidError("模式不存在，或者账号为空");
  }
  const accounts = new Set(row.accounts);
  if (input.allowed) {
    accounts.add(account);
  } else {
    accounts.delete(account);
  }
  await db.namespacePattern.update({
    where,
    data: { accounts: [...accounts].sort() },
  });
  await audit(
    "namespace-pattern",
    `${input.environmentId}/${patternName(prefix)}:${account}`,
    input.allowed ? "update" : "delete",
    viewer.username
  );
}

/** 删除模式：要先没有派生的命名空间、模板里也没有 Secret */
export async function deleteNamespacePattern(
  viewer: Viewer,
  environmentId: string,
  pattern: string
): Promise<void> {
  assertOps(viewer);
  const prefix = parsePatternOrThrow(pattern);
  const [derived, templates] = await Promise.all([
    db.clusterNamespace.count({ where: { environmentId, pattern: prefix } }),
    db.namespaceSecret.count({
      where: { environmentId, namespace: patternName(prefix) },
    }),
  ]);
  if (derived > 0) {
    throw new NamespaceInvalidError(
      `还有 ${derived} 个从这个模式派生的命名空间，先删掉它们`
    );
  }
  if (templates > 0) {
    throw new NamespaceInvalidError(
      "模板里还有共享 Secrets 或仓库凭证，先在「凭证与 Secrets」里删掉"
    );
  }
  await db.namespacePattern.deleteMany({ where: { environmentId, prefix } });
  await audit(
    "namespace-pattern",
    `${environmentId}/${patternName(prefix)}`,
    "delete",
    viewer.username
  );
}

/** 新建命名空间，建好后再加账号。名字不能占用 u- 前缀（留给各账号默认的命名空间） */
export async function createNamespace(
  viewer: Viewer,
  environmentId: string,
  name: string
): Promise<void> {
  assertOps(viewer);
  await getEnvironmentOrThrow(environmentId);
  assertRegistrableName(name);
  const patterns = await db.namespacePattern.findMany({
    where: { environmentId },
  });
  const prefix = findPrefix(
    patterns.map((pattern) => pattern.prefix),
    name
  );
  if (prefix) {
    throw new NamespaceInvalidError(
      `${name} 落在模式 ${patternName(prefix)} 里，会在第一次部署时自动登记，不用单独建`
    );
  }
  const exists = await db.clusterNamespace.findUnique({
    where: { environmentId_name: { environmentId, name } },
  });
  if (exists) {
    throw new NamespaceInvalidError(`命名空间 ${name} 已经存在`);
  }
  await db.clusterNamespace.create({
    data: {
      environmentId,
      name,
      accounts: [],
      createdBy: viewer.username,
    },
  });
  await audit(
    "namespace",
    `${environmentId}/${name}`,
    "create",
    viewer.username
  );
}

/**
 * 给命名空间加 / 减账号。账号默认的 u-<账号> 也可以加别人；把账号本人移除后，
 * 它不会再被自动加回来（登记已经在了），要用时由管理员再加上
 */
export async function setNamespaceAccount(
  viewer: Viewer,
  input: {
    environmentId: string;
    name: string;
    account: string;
    allowed: boolean;
  }
): Promise<void> {
  assertOps(viewer);
  const account = input.account.trim();
  const row = await db.clusterNamespace.findUnique({
    where: {
      environmentId_name: {
        environmentId: input.environmentId,
        name: input.name,
      },
    },
  });
  if (!(row && account)) {
    throw new NamespaceInvalidError("命名空间不存在，或者账号为空");
  }
  if (row.pattern) {
    throw new NamespaceInvalidError(
      `${input.name} 从模式 ${patternName(row.pattern)} 派生，账号跟着模式走，到模式上改`
    );
  }
  const accounts = new Set(row.accounts);
  if (input.allowed) {
    accounts.add(account);
  } else {
    accounts.delete(account);
  }
  await db.clusterNamespace.update({
    where: {
      environmentId_name: {
        environmentId: input.environmentId,
        name: input.name,
      },
    },
    data: { accounts: [...accounts].sort() },
  });
  await audit(
    "namespace",
    `${input.environmentId}/${input.name}:${account}`,
    input.allowed ? "update" : "delete",
    viewer.username
  );
}

/**
 * 删除登记。里面还有应用时不能删。一般只删登记，集群里的 namespace 不动；
 * 派生的命名空间连集群里的一起删（清理 PR 关闭时 CI 没删成的）
 */
export async function deleteNamespace(
  viewer: Viewer,
  environmentId: string,
  name: string
): Promise<void> {
  assertOps(viewer);
  const apps = await db.app.count({
    where: { environmentId, namespace: name },
  });
  if (apps > 0) {
    throw new NamespaceInvalidError("命名空间里还有应用，不能删除");
  }
  const row = await db.clusterNamespace.findUnique({
    where: { environmentId_name: { environmentId, name } },
  });
  if (row?.pattern) {
    await removeDerivedNamespace(environmentId, name, viewer.username);
    return;
  }
  await db.clusterNamespace.deleteMany({ where: { environmentId, name } });
  await audit(
    "namespace",
    `${environmentId}/${name}`,
    "delete",
    viewer.username
  );
}
