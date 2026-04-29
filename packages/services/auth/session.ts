"use server";

import { auth } from "./client";

/**
 * 删除指定用户的所有 sessions（强制用户下线）
 * @param userId {string} 用户 ID
 * @returns {Promise<void>}
 */
export async function deleteUserSessions(userId: string): Promise<void> {
  // 1. 查询该用户的所有 sessions
  const sessions = await auth
    .listSessions({
      query: {
        subject: userId,
      },
    })
    .then((res) => res.data);

  if (sessions.length === 0) {
    return;
  }

  // 2. 并发删除所有 sessions
  await Promise.all(
    sessions.map((session) =>
      auth.deleteSession({ path: { sessionId: session.id } })
    )
  );
}
