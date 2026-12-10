import { env } from "@repo/config";
import { getStargateClient, StargateApiError } from "@repo/stargate";

import type { User } from "./types";

export function getAccountRoles(accountId: string): string[] {
  return env.CYCLOPS_ADMIN_ACCOUNT_IDS.includes(accountId) ? ["admin"] : [];
}

/**
 * 账号此刻是不是管理员。令牌只记账号名，用的时候按这里现查：账号不再是管理员，令牌也随之失去管理员的范围。
 * 账号名和会话里的一致：local 模式是 LOCAL_USERNAME，Stargate 是 accountId
 */
export function isAdminAccount(username: string): boolean {
  if (env.CYCLOPS_AUTH_MODE === "local") {
    return username === env.LOCAL_USERNAME;
  }
  return getAccountRoles(username).includes("admin");
}

export async function getUserSafe(id: string): Promise<User | undefined> {
  if (env.CYCLOPS_AUTH_MODE === "local") {
    if (id !== `local:${env.LOCAL_USERNAME}`) {
      return;
    }
    return {
      id,
      username: env.LOCAL_USERNAME,
      name: env.LOCAL_USERNAME,
      ns: "",
      roles: ["admin"],
      active: true,
    };
  }
  try {
    const account = await getStargateClient().accounts.get(id);
    if (!account.active) {
      return;
    }
    return {
      id: account.id,
      username: account.username ?? account.id,
      name: account.username ?? account.phone ?? account.email ?? account.id,
      ns: account.ns ?? "",
      phone: account.phone,
      roles: getAccountRoles(account.id),
      active: account.active,
      createdAt: new Date(account.createdAt),
      updatedAt: new Date(account.updatedAt),
    };
  } catch (error) {
    if (error instanceof StargateApiError && error.status === 404) {
      return;
    }
    throw error;
  }
}
