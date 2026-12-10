import { createHash, randomBytes } from "node:crypto";

import { nameSchema, parsePattern } from "@repo/agent-protocol";
import { db } from "@repo/db";
import z from "zod";

import { isAdminAccount } from "../auth";
import { audit } from "./audit";
import { UserTokenInvalidError } from "./errors";
import type { Viewer } from "./viewer";

/**
 * 个人访问令牌（docs/plans/2026-12-07-ci-deploy-ui-apps.md 第 1 节）：给应用仓库的 CI 用。
 * 令牌代表签发它的账号，但不带运维权限；能用哪些命名空间按账号调用时的权限算，
 * namespaces 不为空时再和它取交集。范围里可以写模式（`集群/前缀*`，ADR-0011），
 * 匹配它的命名空间都算。
 */

const TOKEN_PREFIX = "cyp_";
export const USER_TOKEN_PATTERN = /^cyp_[A-Za-z0-9_-]{20,}$/;
const DEFAULT_EXPIRES_DAYS = 90;
const MAX_TOKENS_PER_USER = 20;
const DAY_MS = 24 * 60 * 60_000;

const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export type UserTokenSummary = {
  id: string;
  name: string;
  /** 「集群/命名空间」或「集群/前缀*」；空表示这个账号能用的全部命名空间 */
  namespaces: string[];
  expiresAt: string | null;
  lastUsedAt: string | null;
  lastUsedFrom: string | null;
  createdAt: string;
};

/** 令牌解析出来的身份：普通用户，外加令牌自己的命名空间范围 */
export type TokenActor = {
  viewer: Viewer;
  tokenId: string;
  tokenName: string;
  namespaces: string[];
};

const namespaceRef = z
  .string()
  .regex(
    /^[a-z0-9-]+\/[a-z0-9-]+\*?$/,
    "命名空间要写成「集群/命名空间」或「集群/前缀*」"
  );

const issueSchema = z.object({
  name: z.string().trim().min(1, "请填写名称").max(60),
  namespaces: z.array(namespaceRef).max(50).default([]),
  /** 有效天数；0 表示不过期 */
  expiresInDays: z
    .number()
    .int()
    .min(0)
    .max(3650)
    .default(DEFAULT_EXPIRES_DAYS),
});

function toSummary(row: {
  id: string;
  name: string;
  namespaces: string[];
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  lastUsedFrom: string | null;
  createdAt: Date;
}): UserTokenSummary {
  return {
    id: row.id,
    name: row.name,
    namespaces: row.namespaces,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    lastUsedFrom: row.lastUsedFrom,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listUserTokens(
  viewer: Viewer
): Promise<UserTokenSummary[]> {
  const rows = await db.userToken.findMany({
    where: { username: viewer.username },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(toSummary);
}

/** 签发一个令牌。明文只在这里返回一次 */
export async function issueUserToken(
  viewer: Viewer,
  input: unknown
): Promise<{ token: string; summary: UserTokenSummary }> {
  const parsed = issueSchema.safeParse(input);
  if (!parsed.success) {
    throw new UserTokenInvalidError(
      parsed.error.issues[0]?.message ?? "令牌的参数不正确"
    );
  }
  const data = parsed.data;
  for (const ref of data.namespaces) {
    const [cluster, namespace] = ref.split("/");
    const valid = namespace?.endsWith("*")
      ? parsePattern(namespace) !== null
      : nameSchema.safeParse(namespace).success;
    if (!(nameSchema.safeParse(cluster).success && valid)) {
      throw new UserTokenInvalidError(`命名空间 ${ref} 不合法`);
    }
  }
  const count = await db.userToken.count({
    where: { username: viewer.username },
  });
  if (count >= MAX_TOKENS_PER_USER) {
    throw new UserTokenInvalidError(
      `每个账号最多 ${MAX_TOKENS_PER_USER} 个令牌，先吊销不用的`
    );
  }
  const token = `${TOKEN_PREFIX}${randomBytes(30).toString("base64url")}`;
  const row = await db.userToken.create({
    data: {
      username: viewer.username,
      name: data.name,
      tokenHash: hash(token),
      namespaces: [...new Set(data.namespaces)].sort(),
      expiresAt:
        data.expiresInDays === 0
          ? null
          : new Date(Date.now() + data.expiresInDays * DAY_MS),
    },
  });
  await audit("user-token", row.id, "create", viewer.username);
  return { token, summary: toSummary(row) };
}

export async function revokeUserToken(
  viewer: Viewer,
  id: string
): Promise<void> {
  const { count } = await db.userToken.deleteMany({
    where: { id, username: viewer.username },
  });
  if (count === 0) {
    throw new UserTokenInvalidError("令牌不存在");
  }
  await audit("user-token", id, "delete", viewer.username);
}

/** 部署 API 用：令牌有效时返回它代表的身份，并记下最后使用的时间 */
export async function resolveUserToken(
  token: string,
  usedFrom?: string
): Promise<TokenActor | null> {
  if (!USER_TOKEN_PATTERN.test(token)) {
    return null;
  }
  const row = await db.userToken.findUnique({
    where: { tokenHash: hash(token) },
  });
  if (!row || (row.expiresAt && row.expiresAt.getTime() <= Date.now())) {
    return null;
  }
  await db.userToken.update({
    where: { id: row.id },
    data: {
      lastUsedAt: new Date(),
      ...(usedFrom && { lastUsedFrom: usedFrom }),
    },
  });
  return {
    // 令牌只能调用部署接口；管理员的令牌在那里能用全部命名空间（ADR-0013）
    viewer: { username: row.username, isAdmin: isAdminAccount(row.username) },
    tokenId: row.id,
    tokenName: row.name,
    namespaces: row.namespaces,
  };
}

/** 审计和操作记录里的操作人：账号（令牌名） */
export const tokenOperator = (actor: TokenActor) =>
  `${actor.viewer.username}（${actor.tokenName}）`;
