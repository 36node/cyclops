import {
  nameSchema,
  type SecretContext,
  sharedSecretContext,
} from "@repo/agent-protocol";
import { db } from "@repo/db";
import z from "zod";

import { APP_PROFILE } from "./app";
import {
  AppNotFoundError,
  NamespaceForbiddenError,
  SecretInvalidError,
} from "./errors";
import { assertNamespaceAccess, personalNamespace } from "./namespace";
import { tokenAllows } from "./namespace-rules";
import {
  deleteSharedSecret,
  getNamespaceSecrets,
  type NamespaceScope,
  setSharedSecrets,
} from "./namespace-secret";
import {
  deleteTargetSecrets,
  getTargetSecrets,
  setTargetSecrets,
} from "./secrets";
import type { TargetRef } from "./types";
import { type TokenActor, tokenOperator } from "./user-token";

/**
 * 用个人令牌管理 Secret（`cyclops secret`）：和 `cyclops apply` 一样按「集群 + 命名空间 + 名称」定位。
 * 带 app 是这个应用的 Secret；不带是命名空间的共享 Secrets，namespace 写成「前缀*」时是模式的模板。
 * 权限同 apply：令牌的命名空间范围 + 账号此刻的权限，都满足才放行。
 * 值由录入方用集群公钥加密，这里只转发密文（ADR-0003 第 4 条）。
 */

const locatorSchema = z.object({
  cluster: nameSchema,
  /** 不填是令牌主人的个人命名空间；「前缀*」是模式的模板（只有共享 Secrets） */
  namespace: z
    .string()
    .regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(-\*)?$/, "命名空间不合法")
    .max(64)
    .optional(),
  /** 应用的名称 */
  app: nameSchema.optional(),
});

export type TokenSecrets = {
  cluster: string;
  namespace: string;
  /** 应用的名称；共享 Secrets 为 null */
  app: string | null;
  online: boolean;
  publicKey: string | null;
  publicKeyFingerprint: string | null;
  /** 加密上下文里除变量名以外的部分，录入方加上变量名后交给 sealSecret */
  seal: Omit<SecretContext, "name">;
  entries: {
    name: string;
    /** 集群里是否真的有；问不到集群时是 null */
    set: boolean | null;
    updatedAt: string | null;
    updatedBy: string | null;
  }[];
};

type Located =
  | { kind: "app"; ref: TargetRef; namespace: string; app: string }
  | { kind: "shared"; scope: NamespaceScope };

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new SecretInvalidError(
      `${issue?.path.join(".") ?? ""} ${issue?.message ?? "输入不合法"}`.trim()
    );
  }
  return parsed.data;
}

async function locate(actor: TokenActor, input: unknown): Promise<Located> {
  const locator = parse(locatorSchema, input);
  const namespace =
    locator.namespace ?? personalNamespace(actor.viewer.username);
  // 模板不是一个具体的命名空间：令牌范围里要原样写着这个模式（或者没有限定范围）
  const allowed = namespace.endsWith("*")
    ? actor.namespaces.length === 0 ||
      actor.namespaces.includes(`${locator.cluster}/${namespace}`)
    : tokenAllows(actor.namespaces, locator.cluster, namespace);
  if (!allowed) {
    throw new NamespaceForbiddenError(
      `令牌「${actor.tokenName}」不能用 ${locator.cluster}/${namespace}`
    );
  }
  if (!locator.app) {
    // 账号的权限（命名空间或模式）由 namespace-secret 里的 resolveScope 检查
    return {
      kind: "shared",
      scope: { environmentId: locator.cluster, namespace },
    };
  }
  if (namespace.endsWith("*")) {
    throw new SecretInvalidError(
      "模式（前缀*）上只有共享 Secrets，不能带 --app"
    );
  }
  await assertNamespaceAccess(actor.viewer, locator.cluster, namespace);
  const app = await db.app.findFirst({
    where: { environmentId: locator.cluster, namespace, name: locator.app },
  });
  if (!app) {
    throw new AppNotFoundError(
      `${locator.cluster}/${namespace} 里没有应用 ${locator.app}（可以先用 cyclops apply --action create-only 创建）`
    );
  }
  return {
    kind: "app",
    ref: {
      appId: app.key,
      environmentId: app.environmentId,
      profile: APP_PROFILE,
    },
    namespace,
    app: app.name,
  };
}

type AppView = Awaited<ReturnType<typeof getTargetSecrets>>;
type SharedView = Awaited<ReturnType<typeof getNamespaceSecrets>>;

function appView(
  located: Extract<Located, { kind: "app" }>,
  view: AppView
): TokenSecrets {
  return {
    cluster: view.environmentId,
    namespace: located.namespace,
    app: located.app,
    online: view.online,
    publicKey: view.publicKey,
    publicKeyFingerprint: view.publicKeyFingerprint,
    seal: {
      envId: view.environmentId,
      appId: located.ref.appId,
      namespace: view.target.namespace,
      release: view.target.release,
    },
    entries: view.entries.map(({ name, set, updatedAt, updatedBy }) => ({
      name,
      set,
      updatedAt,
      updatedBy,
    })),
  };
}

function sharedView(view: SharedView): TokenSecrets {
  const { name: _name, ...seal } = sharedSecretContext(
    view.environmentId,
    view.namespace,
    ""
  );
  return {
    cluster: view.environmentId,
    namespace: view.namespace,
    app: null,
    online: view.online,
    publicKey: view.publicKey,
    publicKeyFingerprint: view.publicKeyFingerprint,
    seal,
    entries: view.shared.map(({ name, set, updatedAt, updatedBy }) => ({
      name,
      set,
      updatedAt,
      updatedBy,
    })),
  };
}

/** 有哪些变量、是否已设置，以及加密要用的集群公钥和上下文。不返回任何值 */
export async function getSecretsWithToken(
  actor: TokenActor,
  input: unknown
): Promise<TokenSecrets> {
  const located = await locate(actor, input);
  if (located.kind === "app") {
    return appView(located, await getTargetSecrets(located.ref));
  }
  return sharedView(await getNamespaceSecrets(actor.viewer, located.scope));
}

/** items 里的值必须已经用 getSecretsWithToken 返回的公钥和上下文加密 */
export async function setSecretsWithToken(
  actor: TokenActor,
  input: unknown,
  items: unknown
): Promise<TokenSecrets> {
  const located = await locate(actor, input);
  const operator = tokenOperator(actor);
  if (located.kind === "app") {
    return appView(
      located,
      await setTargetSecrets(located.ref, items, operator)
    );
  }
  return sharedView(
    await setSharedSecrets(actor.viewer, located.scope, items, operator)
  );
}

/** 删除变量。all 清除应用的整个 Secret；共享 Secrets 不能一次清空 */
export async function deleteSecretsWithToken(
  actor: TokenActor,
  input: unknown,
  names: unknown,
  all = false
): Promise<TokenSecrets> {
  const located = await locate(actor, input);
  const operator = tokenOperator(actor);
  if (located.kind === "app") {
    return appView(
      located,
      await deleteTargetSecrets(located.ref, all ? "all" : names, operator)
    );
  }
  if (all) {
    throw new SecretInvalidError(
      "共享 Secrets 是命名空间里的应用共用的，不能一次清空，请逐个写出变量名"
    );
  }
  return sharedView(
    await deleteSharedSecret(actor.viewer, located.scope, names, operator)
  );
}
