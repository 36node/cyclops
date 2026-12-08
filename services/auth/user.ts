import { env } from "@repo/config";
import { getStargateClient, StargateApiError } from "@repo/stargate";

import type { User } from "./types";

export function getAccountRoles(accountId: string): string[] {
  return env.CYCLOPS_ADMIN_ACCOUNT_IDS.includes(accountId) ? ["admin"] : [];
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
