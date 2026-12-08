import { nameSchema } from "@repo/agent-protocol";
import { db, NamespaceKind } from "@repo/db";

import { audit } from "./audit";
import { getEnvironmentOrThrow, isEnvironmentOnline } from "./environment";
import { NamespaceForbiddenError, NamespaceInvalidError } from "./errors";

/**
 * 命名空间是隔离和权限的单位（ADR-0004）：能用一个命名空间的账号，能看到并操作里面的全部应用。
 * 每个账号在每个集群有一个个人命名空间，第一次用到时登记；共享命名空间由管理员建。
 * 这里只登记「谁能用」，K8s 里的 namespace 由 agent 在第一次部署或写 Secret 时创建。
 */

export type Viewer = {
  /** 账号的登录名 */
  username: string;
  /** 管理员：能看集群监控、管理命名空间 */
  isAdmin: boolean;
};

export type UsableNamespace = {
  environmentId: string;
  name: string;
  kind: "personal" | "shared";
  /** 集群的 agent 是否在线 */
  online: boolean;
};

export type ClusterNamespaceSummary = {
  name: string;
  kind: "personal" | "shared";
  accounts: string[];
  apps: number;
};

const NON_NAME_CHARS = /[^a-z0-9-]+/g;
const EDGE_DASHES = /^-+|-+$/g;
const MAX_ACCOUNT_SLUG = 40;

/** 个人命名空间的名字：u-<账号>。账号里不能用在 K8s 名字里的字符换成 - */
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

const kindValue = (kind: NamespaceKind) =>
  kind === NamespaceKind.PERSONAL ? "personal" : "shared";

/** 这个账号能用的命名空间，按集群排列。顺带把还没登记的个人命名空间登记上 */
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
      kind: NamespaceKind.PERSONAL,
      accounts: [viewer.username],
      createdBy: viewer.username,
    })),
    skipDuplicates: true,
  });
  const rows = await db.clusterNamespace.findMany({
    where: {
      environmentId: { in: environments.map((environment) => environment.id) },
      accounts: { has: viewer.username },
    },
    orderBy: [{ environmentId: "asc" }, { kind: "asc" }, { name: "asc" }],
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
    kind: kindValue(row.kind),
    online: online.get(row.environmentId) ?? false,
  }));
}

export async function assertNamespaceAccess(
  viewer: Viewer,
  environmentId: string,
  namespace: string
): Promise<void> {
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
      orderBy: [{ kind: "asc" }, { name: "asc" }],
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
    kind: kindValue(row.kind),
    accounts: row.accounts,
    apps: appCount.get(row.name) ?? 0,
  }));
}

/** 新建共享命名空间。名字不能占用个人命名空间的 u- 前缀 */
export async function createSharedNamespace(
  viewer: Viewer,
  environmentId: string,
  name: string
): Promise<void> {
  assertOps(viewer);
  await getEnvironmentOrThrow(environmentId);
  const parsed = nameSchema.safeParse(name);
  if (!parsed.success || name.startsWith("u-")) {
    throw new NamespaceInvalidError(
      "名称只能包含小写字母、数字和 -，并且不能以 u- 开头（留给个人命名空间）"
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
      kind: NamespaceKind.SHARED,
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

/** 给共享命名空间加 / 减账号。个人命名空间只属于一个账号，不能改 */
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
  if (!row || row.kind !== NamespaceKind.SHARED || !account) {
    throw new NamespaceInvalidError("只能调整共享命名空间的账号");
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

/** 删除登记。里面还有应用时不能删；集群里的 namespace 不在这里删 */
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
  await db.clusterNamespace.deleteMany({ where: { environmentId, name } });
  await audit(
    "namespace",
    `${environmentId}/${name}`,
    "delete",
    viewer.username
  );
}
