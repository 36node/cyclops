import {
  type Manifest,
  type Result,
  sealedSecretSchema,
  secretNameSchema,
  type Target,
} from "@repo/agent-protocol";
import { DeploymentAction, db, type Release } from "@repo/db";
import z from "zod";

import { assertAppNotDeleting } from "./app-cleanup";
import { audit } from "./audit";
import {
  assertTargetNotOwnedByAnotherApp,
  buildDeployTarget,
  toTargetRef,
} from "./deployment";
import { getEnvironmentOrThrow, isEnvironmentOnline } from "./environment";
import {
  EnvironmentOfflineError,
  ReleaseNotFoundError,
  SecretInvalidError,
} from "./errors";
import { releaseProfiles } from "./release";
import { requestAgent } from "./request";
import type { TargetRef, TargetSecretEntry, TargetSecrets } from "./types";

/**
 * 应用的 Secret（ADR-0003 第 4 条）。cyclops 在这里只做三件事：
 * 告诉录入方该用哪把公钥、给哪个目标加密；把密文原样转给那个集群的 agent；
 * 记下变量名、修改人和时间。值和密文都不落库、不进日志、不进审计。
 */

const itemsSchema = z
  .array(z.object({ name: secretNameSchema, sealed: sealedSecretSchema }))
  .min(1)
  .max(100);
const namesSchema = z.array(secretNameSchema).min(1).max(200);

const SET_TIMEOUT_MS = 30_000;
const STATUS_TIMEOUT_MS = 8000;

const declaredIn = (release: Release | null | undefined): string[] =>
  (release?.manifest as Manifest | null | undefined)?.secrets ?? [];

/**
 * Secret 写到哪个目标、最新版本声明了哪些变量。
 * 目标可以还没部署（先录入再部署），也可以已经卸载（卸载默认保留 Secret），
 * 所以不能只从「当前部署着的东西」里取：
 * 部署着就用那次部署的目标，否则按最新版本的 profile 计算。
 */
async function resolveSecretTarget(
  ref: TargetRef
): Promise<{ target: Target; declared: string[] }> {
  // 界面上创建的应用（ADR-0004）：目标就是应用自己的 release，不用从版本里推
  const app = await db.app.findUnique({ where: { key: ref.appId } });
  if (app) {
    if (app.environmentId !== ref.environmentId) {
      throw new ReleaseNotFoundError(
        `应用 ${app.id} 不在集群 ${ref.environmentId} 上`
      );
    }
    return {
      target: { type: "helm", release: app.release, namespace: app.namespace },
      declared: [],
    };
  }
  const [last, latest] = await Promise.all([
    db.deployment.findFirst({
      where: {
        appId: ref.appId,
        environmentId: ref.environmentId,
        profile: ref.profile,
      },
      include: { release: true },
      orderBy: { createdAt: "desc" },
    }),
    db.release.findFirst({
      where: { appId: ref.appId },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const inLatest = latest && releaseProfiles(latest)[ref.profile] !== undefined;
  const declared = declaredIn(inLatest ? latest : (last?.release ?? latest));

  let target: Target;
  if (last && (last.action === DeploymentAction.DEPLOY || !inLatest)) {
    target = last.target as Target;
  } else if (latest && inLatest) {
    target = toTargetRef(buildDeployTarget(latest, ref.profile));
  } else {
    throw new ReleaseNotFoundError(
      `应用 ${ref.appId} 没有带 profile ${ref.profile} 的版本`
    );
  }
  // profile 可以自己指定 release / namespace：不检查的话，一个应用能改写另一个应用的 Secret
  await assertTargetNotOwnedByAnotherApp(ref.appId, ref.environmentId, target);
  return { target, declared };
}

async function buildView(
  ref: TargetRef,
  resolved: { target: Target; declared: string[] },
  live: string[] | null
): Promise<TargetSecrets> {
  const [environment, records] = await Promise.all([
    getEnvironmentOrThrow(ref.environmentId),
    db.targetSecret.findMany({
      where: {
        appId: ref.appId,
        environmentId: ref.environmentId,
        profile: ref.profile,
      },
    }),
  ]);
  const recordByName = new Map(records.map((record) => [record.name, record]));
  // 问不到集群时，把登记过的名字也列出来（状态显示为未知）
  const names = new Set([
    ...resolved.declared,
    ...(live ?? recordByName.keys()),
  ]);
  const entries: TargetSecretEntry[] = [...names].sort().map((name) => {
    const record = recordByName.get(name);
    return {
      name,
      declared: resolved.declared.includes(name),
      set: live ? live.includes(name) : null,
      updatedAt: record?.updatedAt.toISOString() ?? null,
      updatedBy: record?.updatedBy ?? null,
    };
  });
  return {
    environmentId: environment.id,
    online: isEnvironmentOnline(environment),
    publicKey: environment.publicKey,
    publicKeyFingerprint: environment.publicKeyFingerprint,
    target: resolved.target,
    entries,
  };
}

const namesFrom = (result: Result): string[] | null =>
  result.snapshot?.secretNames ?? null;

async function requireOnline(environmentId: string): Promise<void> {
  const environment = await getEnvironmentOrThrow(environmentId);
  if (!isEnvironmentOnline(environment)) {
    throw new EnvironmentOfflineError(`集群 ${environment.id} 的 agent 不在线`);
  }
}

/** 一个目标的 Secret 情况。「是否已设置」现问 agent，问不到就是未知 */
export async function getTargetSecrets(ref: TargetRef): Promise<TargetSecrets> {
  const resolved = await resolveSecretTarget(ref);
  const environment = await getEnvironmentOrThrow(ref.environmentId);
  let live: string[] | null = null;
  if (isEnvironmentOnline(environment)) {
    try {
      live = namesFrom(
        await requestAgent(
          environment.id,
          { action: "status", target: resolved.target },
          { timeoutMs: STATUS_TIMEOUT_MS }
        )
      );
    } catch {
      live = null;
    }
  }
  return buildView(ref, resolved, live);
}

/**
 * 把密文转给目标集群的 agent。items 里的值已经由录入方用集群公钥加密，
 * 这里解不开，也不保存。
 */
export async function setTargetSecrets(
  ref: TargetRef,
  input: unknown,
  operator?: string
): Promise<TargetSecrets> {
  const parsed = itemsSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new SecretInvalidError(
      `Secret 不合法: ${issue?.path.join(".") ?? ""} ${issue?.message ?? ""}`.trim()
    );
  }
  const names = parsed.data.map((item) => item.name);
  if (new Set(names).size !== names.length) {
    throw new SecretInvalidError("同一个变量出现了两次");
  }
  await assertAppNotDeleting(ref.appId);
  await requireOnline(ref.environmentId);
  const resolved = await resolveSecretTarget(ref);

  const result = await requestAgent(
    ref.environmentId,
    {
      action: "secret.set",
      target: resolved.target,
      appId: ref.appId,
      items: parsed.data,
    },
    { timeoutMs: SET_TIMEOUT_MS }
  );

  await db.$transaction(
    names.map((name) =>
      db.targetSecret.upsert({
        where: {
          appId_environmentId_profile_name: { ...ref, name },
        },
        create: { ...ref, name, updatedBy: operator },
        // updatedAt 由 @updatedAt 维护；operator 没变时也要刷新时间
        update: { updatedBy: operator ?? null, updatedAt: new Date() },
      })
    )
  );
  await audit(
    "deployment-secrets",
    `${ref.appId}/${ref.environmentId}/${ref.profile}:${names.join(",")}`,
    "update",
    operator
  );
  return buildView(ref, resolved, namesFrom(result));
}

/** 删除变量；names 为 "all" 时清除这个目标的整个 Secret */
export async function deleteTargetSecrets(
  ref: TargetRef,
  input: unknown,
  operator?: string
): Promise<TargetSecrets> {
  const all = input === "all";
  const parsed = all ? null : namesSchema.safeParse(input);
  if (parsed && !parsed.success) {
    throw new SecretInvalidError("要删除的变量名不合法");
  }
  const names = parsed?.data ?? [];
  await assertAppNotDeleting(ref.appId);
  await requireOnline(ref.environmentId);
  const resolved = await resolveSecretTarget(ref);

  const result = await requestAgent(
    ref.environmentId,
    {
      action: "secret.delete",
      target: resolved.target,
      appId: ref.appId,
      names,
      all,
    },
    { timeoutMs: SET_TIMEOUT_MS }
  );

  await db.targetSecret.deleteMany({
    where: {
      appId: ref.appId,
      environmentId: ref.environmentId,
      profile: ref.profile,
      ...(all ? {} : { name: { in: names } }),
    },
  });
  await audit(
    "deployment-secrets",
    `${ref.appId}/${ref.environmentId}/${ref.profile}:${all ? "*" : names.join(",")}`,
    "delete",
    operator
  );
  return buildView(ref, resolved, namesFrom(result));
}

/**
 * 同一个值要录到多个集群时用：这个应用的这个 profile 在每个可用集群上的目标和公钥。
 * 录入方对每个集群分别加密（各自的公钥、各自的目标），再逐个提交。
 */
export async function listSecretClusters(
  ref: Pick<TargetRef, "appId" | "profile">
): Promise<
  {
    environmentId: string;
    online: boolean;
    publicKey: string | null;
    publicKeyFingerprint: string | null;
    target: Target;
  }[]
> {
  // 界面上创建的应用（ADR-0004）只在一个集群里
  const app = await db.app.findUnique({ where: { key: ref.appId } });
  const environments = await db.environment.findMany({
    where: { revokedAt: null, ...(app && { id: app.environmentId }) },
    orderBy: { id: "asc" },
  });
  const clusters = await Promise.all(
    environments.map(async (environment) => {
      try {
        const { target } = await resolveSecretTarget({
          ...ref,
          environmentId: environment.id,
        });
        return {
          environmentId: environment.id,
          online: isEnvironmentOnline(environment),
          publicKey: environment.publicKey,
          publicKeyFingerprint: environment.publicKeyFingerprint,
          target,
        };
      } catch {
        // 这个集群上的目标属于别的应用，或者没有这个 profile：不列出来
        return null;
      }
    })
  );
  return clusters.filter((cluster) => cluster !== null);
}
