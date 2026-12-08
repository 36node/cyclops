"use server";

import { issueUserToken, revokeUserToken } from "@repo/services/deploy";
import { revalidatePath } from "next/cache";

import { createAction } from "@/lib/action";
import { requireViewer } from "@/lib/viewer";

export type IssueTokenInput = {
  name: string;
  /** 「集群/命名空间」；空表示这个账号能用的全部命名空间 */
  namespaces: string[];
  /** 有效天数；0 表示不过期 */
  expiresInDays: number;
};

/** 签发个人令牌，明文只在这里返回一次 */
export const issueTokenAction = createAction(async (input: IssueTokenInput) => {
  const result = await issueUserToken(await requireViewer(), input);
  revalidatePath("/tokens");
  return result;
});

export const revokeTokenAction = createAction(async (id: string) => {
  await revokeUserToken(await requireViewer(), id);
  revalidatePath("/tokens");
});
