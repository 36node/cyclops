import {
  FEATURE_NAMESPACE_PATTERNS,
  type NamespaceSecrets,
  namespaceSecretsSchema,
  namespaceTarget,
  parsePattern,
  type Result,
  templateTarget,
} from "@repo/agent-protocol";
import { db } from "@repo/db";

import { getEnvironmentOrThrow, isEnvironmentOnline } from "./environment";
import { SecretInvalidError } from "./errors";
import {
  assertNamespaceAccess,
  assertPatternAccess,
  type Viewer,
} from "./namespace";
import { requestAgent } from "./request";

/** 历史共享 Secret 仅供核对，登记表和 agent 都只提供名称等元数据。 */
const KIND_SHARED = "shared";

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
  shared: SharedSecretEntry[];
};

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
    db.namespaceSecret.findMany({ where: { ...scope, kind: KIND_SHARED } }),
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
  const byName = new Map(records.map((record) => [record.name, record]));
  const names = new Set([...byName.keys(), ...(live?.shared ?? [])]);
  const shared = [...names].sort().map((name) => ({
    name,
    set: live ? live.shared.includes(name) : null,
    usedBy: apps
      .filter((app) => mentions(app.values, name))
      .map((app) => ({ id: app.id, name: app.name })),
    updatedAt: byName.get(name)?.updatedAt.toISOString() ?? null,
    updatedBy: byName.get(name)?.updatedBy ?? null,
  }));

  return {
    ...scope,
    online: isEnvironmentOnline(environment),
    publicKey: environment.publicKey,
    publicKeyFingerprint: environment.publicKeyFingerprint,
    shared,
  };
}

/** 一个命名空间的历史共享 Secrets。「是否已设置」现问 agent，问不到就是未知 */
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

/** 设置共享 Secrets。items 里的值已经由录入方用集群公钥加密 */
export function setSharedSecrets(
  viewer: Viewer,
  _scope: NamespaceScope,
  _input: unknown,
  /** 审计和登记里的操作人；用个人令牌时是「账号（令牌名）」 */
  _operator = viewer.username
): Promise<NamespaceSecretsView> {
  return Promise.reject(
    new SecretInvalidError("共享 Secrets 写入已取消，请在应用的 Secrets 中维护")
  );
}

/** input 是一个变量名，或者一组变量名 */
export function deleteSharedSecret(
  viewer: Viewer,
  _scope: NamespaceScope,
  _input: unknown,
  _operator = viewer.username
): Promise<NamespaceSecretsView> {
  return Promise.reject(
    new SecretInvalidError("共享 Secrets 写入已取消，请在应用的 Secrets 中维护")
  );
}
