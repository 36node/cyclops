import { nameSchema, TEMPLATE_TARGET_NAMESPACE } from "@repo/agent-protocol";
import { db } from "@repo/db";

import { audit } from "./audit";
import { getEnvironmentOrThrow, isEnvironmentOnline } from "./environment";
import { NamespaceForbiddenError, NamespaceInvalidError } from "./errors";
import type { Viewer } from "./viewer";

/**
 * 命名空间是隔离和权限的单位（ADR-0004）：能用一个命名空间的账号，能看到并操作里面的全部应用。
 * 命名空间不分类型，都可以加多个账号（ADR-0013）。每个账号在每个集群有一个默认的 u-<账号>，
 * 第一次用到时登记、默认只有这个账号；其余的由管理员建，或者管理员第一次部署到那里时自动登记。
 * 管理员能用全部已登记的命名空间。
 * 这里只登记「谁能用」，K8s 里的 namespace 由 agent 在第一次部署或写 Secret 时创建。
 *
 * 模式已取消（ADR-0014），旧接口仅保留明确拒绝，历史表供迁移核对。
 */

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
  registryMigrationPending: boolean;
  owner: string | null;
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
      owner: viewer.username,
    })),
    skipDuplicates: true,
  });
  const environmentIds = environments.map((environment) => environment.id);
  const rows = await db.clusterNamespace.findMany({
    where: {
      environmentId: { in: environmentIds },
      ...(!viewer.isAdmin && {
        accounts: { has: viewer.username },
      }),
    },
    select: { environmentId: true, name: true },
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
    pattern: null,
    online: online.get(row.environmentId) ?? false,
  }));
}

/** 这个账号能用的模式 */
export function listUsablePatterns(_viewer: Viewer): Promise<UsablePattern[]> {
  return Promise.resolve([]);
}

export function assertPatternAccess(
  _viewer: Viewer,
  _environmentId: string,
  _prefix: string
): Promise<void> {
  return Promise.reject(new NamespaceForbiddenError("命名空间模式已取消"));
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
    return { registered: true, prefix: null };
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
  const { environmentId, namespace, operator } = input;
  const { count: created } = await db.clusterNamespace.createMany({
    data: [
      {
        environmentId,
        name: namespace,
        accounts: [],
        owner: operator,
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
export function removeDerivedNamespace(
  _environmentId: string,
  _namespace: string,
  _operator: string
): Promise<void> {
  return Promise.reject(
    new NamespaceInvalidError("命名空间模式已取消，不再删除集群命名空间")
  );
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
  const [rows, counts] = await Promise.all([
    db.clusterNamespace.findMany({
      where: { environmentId },
      select: {
        name: true,
        accounts: true,
        owner: true,
        registryMigrationPending: true,
      },
      orderBy: { name: "asc" },
    }),
    db.app.groupBy({
      by: ["namespace"],
      where: { environmentId },
      _count: { _all: true },
    }),
  ]);
  const appCount = new Map(
    counts.map((item) => [item.namespace, item._count._all])
  );
  return rows.map((row) => ({
    name: row.name,
    accounts: row.accounts,
    owner: row.owner,
    registryMigrationPending: row.registryMigrationPending,
    apps: appCount.get(row.name) ?? 0,
    pattern: null,
  }));
}

/** 集群页「命名空间」里的模式 */
export function listClusterPatterns(
  _viewer: Viewer,
  _environmentId: string
): Promise<ClusterPatternSummary[]> {
  return Promise.resolve([]);
}

/** 登记一个模式（如 my-app-pr-*）。前缀不能占用 u-，不能和已有的模式互为前缀 */
export function createNamespacePattern(
  _viewer: Viewer,
  _environmentId: string,
  _pattern: string
): Promise<void> {
  return Promise.reject(new NamespaceInvalidError("命名空间模式已取消"));
}

/** 给模式加 / 减账号：派生的命名空间同时生效 */
export function setPatternAccount(
  _viewer: Viewer,
  _input: {
    environmentId: string;
    pattern: string;
    account: string;
    allowed: boolean;
  }
): Promise<void> {
  return Promise.reject(new NamespaceInvalidError("命名空间模式已取消"));
}

/** 删除模式：要先没有派生的命名空间、模板里也没有 Secret */
export function deleteNamespacePattern(
  _viewer: Viewer,
  _environmentId: string,
  _pattern: string
): Promise<void> {
  throw new NamespaceInvalidError(
    "命名空间模式已取消，请按迁移文档处理遗留模板"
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
      owner: viewer.username,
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
  const _row = await db.clusterNamespace.findUnique({
    where: { environmentId_name: { environmentId, name } },
  });
  throw new NamespaceInvalidError(
    "为保留仓库凭证同步与归属管理，不再删除命名空间登记"
  );
}
