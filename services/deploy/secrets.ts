import {
  type Result,
  sealedSecretSchema,
  secretNameSchema,
  type Target,
} from "@repo/agent-protocol";
import { db } from "@repo/db";
import z from "zod";

import { assertAppNotDeleting } from "./app-cleanup";
import { findTargetApp } from "./app-target";
import { audit } from "./audit";
import { getEnvironmentOrThrow, isEnvironmentOnline } from "./environment";
import {
  AppNotFoundError,
  EnvironmentOfflineError,
  SecretInvalidError,
} from "./errors";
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

/** 首次部署前和卸载后也只按应用登记定位，不从历史版本推断。 */
async function resolveSecretTarget(ref: TargetRef): Promise<Target> {
  const app = await findTargetApp(ref);
  if (!app) {
    throw new AppNotFoundError();
  }
  return { type: "helm", release: app.release, namespace: app.namespace };
}

/** 创建应用时只取加密上下文，不额外等待 agent 查询 Secret。 */
export async function getTargetSecretContext(ref: TargetRef) {
  const target = await resolveSecretTarget(ref);
  const environment = await getEnvironmentOrThrow(ref.environmentId);
  if (environment.revokedAt) {
    throw new EnvironmentOfflineError();
  }
  return { target, publicKey: environment.publicKey };
}

async function buildView(
  ref: TargetRef,
  target: Target,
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
  const names = new Set(live ?? recordByName.keys());
  const entries: TargetSecretEntry[] = [...names].sort().map((name) => {
    const record = recordByName.get(name);
    return {
      name,
      set: live ? true : null,
      updatedAt: record?.updatedAt.toISOString() ?? null,
      updatedBy: record?.updatedBy ?? null,
    };
  });
  return {
    environmentId: environment.id,
    online: isEnvironmentOnline(environment),
    publicKey: environment.publicKey,
    publicKeyFingerprint: environment.publicKeyFingerprint,
    target,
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
  const target = await resolveSecretTarget(ref);
  const environment = await getEnvironmentOrThrow(ref.environmentId);
  let live: string[] | null = null;
  if (isEnvironmentOnline(environment)) {
    try {
      live = namesFrom(
        await requestAgent(
          environment.id,
          { action: "status", target },
          { timeoutMs: STATUS_TIMEOUT_MS }
        )
      );
    } catch {
      live = null;
    }
  }
  return buildView(ref, target, live);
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
  const target = await resolveSecretTarget(ref);

  const result = await requestAgent(
    ref.environmentId,
    {
      action: "secret.set",
      target,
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
  return buildView(ref, target, namesFrom(result));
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
  const target = await resolveSecretTarget(ref);

  const result = await requestAgent(
    ref.environmentId,
    {
      action: "secret.delete",
      target,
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
  return buildView(ref, target, namesFrom(result));
}
