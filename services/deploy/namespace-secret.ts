import {
  chartRegistryHost,
  FEATURE_NAMESPACE_PATTERNS,
  type NamespaceSecrets,
  namespaceSecretsSchema,
  namespaceTarget,
  parsePattern,
  type Result,
  registryHostSchema,
  registryUsernameSchema,
  sealedSecretSchema,
  secretNameSchema,
  templateTarget,
} from "@repo/agent-protocol";
import { db } from "@repo/db";
import z from "zod";

import { audit } from "./audit";
import {
  assertNamespacePatternSupport,
  getEnvironmentOrThrow,
  isEnvironmentOnline,
} from "./environment";
import { EnvironmentOfflineError, SecretInvalidError } from "./errors";
import {
  assertNamespaceAccess,
  assertPatternAccess,
  type Viewer,
} from "./namespace";
import { requestAgent } from "./request";

/**
 * 命名空间级的 Secret（ADR-0004）：仓库凭证和共享 Secrets，按「集群 × 命名空间」保存，
 * 这个命名空间里的应用都能用。和应用的 Secret 一样，cyclops 只做三件事：
 * 告诉录入方用哪把公钥加密、把密文原样转给那个集群的 agent、记下名字、修改人和时间。
 * 值和密文都不落库、不进日志、不进审计。仓库凭证的用户名不是秘密，会记下来。
 *
 * namespace 写成「前缀*」时是模式的模板（ADR-0011）：值存在 agent 自己的命名空间里，
 * 部署到派生的命名空间前由 agent 写进去。录入时的加密上下文就用「前缀*」，和具体命名空间的不通用。
 */

const KIND_REGISTRY = "registry";
const KIND_SHARED = "shared";

const WRITE_TIMEOUT_MS = 30_000;
const LIST_TIMEOUT_MS = 8000;

/** namespace 是命名空间名，或者模式的写法「前缀*」（模板） */
export type NamespaceScope = { environmentId: string; namespace: string };

/** 这次操作发给 agent 的 target 和附加字段 */
type Resolved = {
  /** 模板时是模式的前缀 */
  prefix: string | null;
  command: {
    target: ReturnType<typeof namespaceTarget>;
    template?: string;
  };
};

/** 检查权限，算出指令的 target：具体命名空间要能用；模板要是模式的账号 */
async function resolveScope(
  viewer: Viewer,
  scope: NamespaceScope
): Promise<Resolved> {
  if (!scope.namespace.endsWith("*")) {
    await assertNamespaceAccess(viewer, scope.environmentId, scope.namespace);
    return {
      prefix: null,
      command: { target: namespaceTarget(scope.namespace) },
    };
  }
  const prefix = parsePattern(scope.namespace);
  if (!prefix) {
    throw new SecretInvalidError(`模式 ${scope.namespace} 不合法`);
  }
  await assertPatternAccess(viewer, scope.environmentId, prefix);
  return { prefix, command: { target: templateTarget(), template: prefix } };
}

export type RegistryCredentialEntry = {
  host: string;
  username: string;
  /** 集群里是否真的有；问不到集群时是 null */
  set: boolean | null;
  /** 这个命名空间里 chart 在这个仓库的应用 */
  usedBy: { id: string; name: string }[];
  updatedAt: string | null;
  updatedBy: string | null;
};

export type SharedSecretEntry = {
  name: string;
  set: boolean | null;
  /** 这个命名空间里 Helm values 提到这个名字的应用 */
  usedBy: { id: string; name: string }[];
  updatedAt: string | null;
  updatedBy: string | null;
};

export type NamespaceSecretsView = NamespaceScope & {
  online: boolean;
  publicKey: string | null;
  publicKeyFingerprint: string | null;
  registry: RegistryCredentialEntry[];
  shared: SharedSecretEntry[];
};

const sharedItemsSchema = z
  .array(z.object({ name: secretNameSchema, sealed: sealedSecretSchema }))
  .min(1)
  .max(100);
const sharedNamesSchema = z.array(secretNameSchema).min(1).max(200);
const registryInputSchema = z.object({
  host: registryHostSchema,
  username: registryUsernameSchema,
  sealed: sealedSecretSchema,
});

function invalid(error: z.ZodError): SecretInvalidError {
  return new SecretInvalidError(error.issues[0]?.message ?? "输入不合法");
}

const WORD_CHARS = /[A-Za-z0-9_]/;

/** values 原文里是否把 name 作为一个完整的词提到（前后不是字母、数字、下划线） */
function mentions(text: string, name: string): boolean {
  let from = text.indexOf(name);
  while (from !== -1) {
    const before = text[from - 1] ?? "";
    const after = text[from + name.length] ?? "";
    if (!(WORD_CHARS.test(before) || WORD_CHARS.test(after))) {
      return true;
    }
    from = text.indexOf(name, from + 1);
  }
  return false;
}

function parseListing(result: Result): NamespaceSecrets | null {
  if (!result.output) {
    return null;
  }
  try {
    const parsed = namespaceSecretsSchema.safeParse(JSON.parse(result.output));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

async function buildView(
  scope: NamespaceScope,
  live: NamespaceSecrets | null
): Promise<NamespaceSecretsView> {
  const prefix = parsePattern(scope.namespace);
  const [environment, records, apps] = await Promise.all([
    getEnvironmentOrThrow(scope.environmentId),
    db.namespaceSecret.findMany({ where: scope }),
    // 模板：用到它的是各个派生命名空间里的应用
    db.app.findMany({
      where: prefix
        ? {
            environmentId: scope.environmentId,
            namespace: { startsWith: prefix },
          }
        : scope,
      orderBy: { name: "asc" },
    }),
  ]);
  const recordOf = (kind: string, name: string) =>
    records.find((record) => record.kind === kind && record.name === name);
  const meta = (kind: string, name: string) => {
    const record = recordOf(kind, name);
    return {
      updatedAt: record?.updatedAt.toISOString() ?? null,
      updatedBy: record?.updatedBy ?? null,
    };
  };
  const namesOf = (kind: string) =>
    records.filter((record) => record.kind === kind).map((r) => r.name);

  // 问不到集群时列出登记过的（状态未知）；问得到时两边取并集，集群里被人直接改过也看得出来
  const liveHosts = new Map(
    (live?.registry ?? []).map((item) => [item.host, item.username])
  );
  const hosts = new Set([...namesOf(KIND_REGISTRY), ...liveHosts.keys()]);
  const registry = [...hosts].sort().map((host) => ({
    host,
    username:
      liveHosts.get(host) || recordOf(KIND_REGISTRY, host)?.username || "",
    set: live ? liveHosts.has(host) : null,
    usedBy: apps
      .filter((app) => chartRegistryHost(app.chartRef) === host)
      .map((app) => ({ id: app.id, name: app.name })),
    ...meta(KIND_REGISTRY, host),
  }));

  const names = new Set([...namesOf(KIND_SHARED), ...(live?.shared ?? [])]);
  const shared = [...names].sort().map((name) => ({
    name,
    set: live ? live.shared.includes(name) : null,
    usedBy: apps
      .filter((app) => mentions(app.values, name))
      .map((app) => ({ id: app.id, name: app.name })),
    ...meta(KIND_SHARED, name),
  }));

  return {
    ...scope,
    online: isEnvironmentOnline(environment),
    publicKey: environment.publicKey,
    publicKeyFingerprint: environment.publicKeyFingerprint,
    registry,
    shared,
  };
}

async function requireOnline(
  environmentId: string,
  resolved: Resolved
): Promise<void> {
  const environment = await getEnvironmentOrThrow(environmentId);
  if (resolved.prefix) {
    // 旧 agent 不认识 template，会把模板写进占位命名空间
    assertNamespacePatternSupport(environment);
  }
  if (!isEnvironmentOnline(environment)) {
    throw new EnvironmentOfflineError(`集群 ${environment.id} 的 agent 不在线`);
  }
}

/** 一个命名空间的仓库凭证和共享 Secrets。「是否已设置」现问 agent，问不到就是未知 */
export async function getNamespaceSecrets(
  viewer: Viewer,
  scope: NamespaceScope
): Promise<NamespaceSecretsView> {
  const resolved = await resolveScope(viewer, scope);
  const environment = await getEnvironmentOrThrow(scope.environmentId);
  const supported =
    !resolved.prefix ||
    environment.agentFeatures.includes(FEATURE_NAMESPACE_PATTERNS);
  let live: NamespaceSecrets | null = null;
  if (isEnvironmentOnline(environment) && supported) {
    try {
      live = parseListing(
        await requestAgent(
          environment.id,
          { action: "namespace.secrets", ...resolved.command },
          { timeoutMs: LIST_TIMEOUT_MS }
        )
      );
    } catch {
      // agent 版本太旧不认识这条指令、或者超时：按未知处理
      live = null;
    }
  }
  return buildView(scope, live);
}

async function saveRecord(
  scope: NamespaceScope,
  kind: string,
  entry: { name: string; username?: string },
  operator: string
) {
  await db.namespaceSecret.upsert({
    where: {
      environmentId_namespace_kind_name: { ...scope, kind, name: entry.name },
    },
    create: {
      ...scope,
      kind,
      name: entry.name,
      username: entry.username,
      updatedBy: operator,
    },
    // updatedAt 由 @updatedAt 维护；operator 没变时也要刷新时间
    update: {
      username: entry.username,
      updatedBy: operator,
      updatedAt: new Date(),
    },
  });
}

const auditId = (scope: NamespaceScope, names: string[]) =>
  `${scope.environmentId}/${scope.namespace}:${names.join(",")}`;

/** 设置一个仓库的凭证。sealed 是录入方用集群公钥加密的密码，这里解不开，也不保存 */
export async function setRegistryCredential(
  viewer: Viewer,
  scope: NamespaceScope,
  input: unknown
): Promise<NamespaceSecretsView> {
  const resolved = await resolveScope(viewer, scope);
  const parsed = registryInputSchema.safeParse(input);
  if (!parsed.success) {
    throw invalid(parsed.error);
  }
  await requireOnline(scope.environmentId, resolved);
  const result = await requestAgent(
    scope.environmentId,
    {
      action: "registry.set",
      ...resolved.command,
      ...parsed.data,
    },
    { timeoutMs: WRITE_TIMEOUT_MS }
  );
  const { host, username } = parsed.data;
  await saveRecord(
    scope,
    KIND_REGISTRY,
    { name: host, username },
    viewer.username
  );
  await audit(
    "namespace-registry",
    auditId(scope, [host]),
    "update",
    viewer.username
  );
  return buildView(scope, parseListing(result));
}

export async function deleteRegistryCredential(
  viewer: Viewer,
  scope: NamespaceScope,
  input: unknown
): Promise<NamespaceSecretsView> {
  const resolved = await resolveScope(viewer, scope);
  const host = registryHostSchema.safeParse(input);
  if (!host.success) {
    throw invalid(host.error);
  }
  await requireOnline(scope.environmentId, resolved);
  const result = await requestAgent(
    scope.environmentId,
    {
      action: "registry.delete",
      ...resolved.command,
      host: host.data,
    },
    { timeoutMs: WRITE_TIMEOUT_MS }
  );
  await db.namespaceSecret.deleteMany({
    where: { ...scope, kind: KIND_REGISTRY, name: host.data },
  });
  await audit(
    "namespace-registry",
    auditId(scope, [host.data]),
    "delete",
    viewer.username
  );
  return buildView(scope, parseListing(result));
}

/** 设置共享 Secrets。items 里的值已经由录入方用集群公钥加密 */
export async function setSharedSecrets(
  viewer: Viewer,
  scope: NamespaceScope,
  input: unknown,
  /** 审计和登记里的操作人；用个人令牌时是「账号（令牌名）」 */
  operator = viewer.username
): Promise<NamespaceSecretsView> {
  const resolved = await resolveScope(viewer, scope);
  const parsed = sharedItemsSchema.safeParse(input);
  if (!parsed.success) {
    throw invalid(parsed.error);
  }
  const names = parsed.data.map((item) => item.name);
  if (new Set(names).size !== names.length) {
    throw new SecretInvalidError("同一个变量出现了两次");
  }
  await requireOnline(scope.environmentId, resolved);
  const result = await requestAgent(
    scope.environmentId,
    {
      action: "shared.set",
      ...resolved.command,
      items: parsed.data,
    },
    { timeoutMs: WRITE_TIMEOUT_MS }
  );
  for (const name of names) {
    await saveRecord(scope, KIND_SHARED, { name }, operator);
  }
  await audit("namespace-secrets", auditId(scope, names), "update", operator);
  return buildView(scope, parseListing(result));
}

/** input 是一个变量名，或者一组变量名 */
export async function deleteSharedSecret(
  viewer: Viewer,
  scope: NamespaceScope,
  input: unknown,
  operator = viewer.username
): Promise<NamespaceSecretsView> {
  const resolved = await resolveScope(viewer, scope);
  const parsed = sharedNamesSchema.safeParse(
    Array.isArray(input) ? input : [input]
  );
  if (!parsed.success) {
    throw invalid(parsed.error);
  }
  const names = [...new Set(parsed.data)];
  await requireOnline(scope.environmentId, resolved);
  const result = await requestAgent(
    scope.environmentId,
    {
      action: "shared.delete",
      ...resolved.command,
      names,
    },
    { timeoutMs: WRITE_TIMEOUT_MS }
  );
  await db.namespaceSecret.deleteMany({
    where: { ...scope, kind: KIND_SHARED, name: { in: names } },
  });
  await audit("namespace-secrets", auditId(scope, names), "delete", operator);
  return buildView(scope, parseListing(result));
}
