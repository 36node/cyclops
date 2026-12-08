import "server-only";

import type { Viewer } from "@repo/services/deploy";
import { notFound } from "next/navigation";

import { loadSession } from "@/stargate";

const LOCAL_PREFIX = "local:";
/** 有这个角色的账号是管理员：能看集群监控、管命名空间 */
const ADMIN_ROLE = "admin";

/** 当前登录的账号在应用管理里的身份。没登录时返回 null */
export async function loadViewer(): Promise<Viewer | null> {
  const session = await loadSession();
  if (!session) {
    return null;
  }
  const subject = session.subject;
  return {
    username: subject.startsWith(LOCAL_PREFIX)
      ? subject.slice(LOCAL_PREFIX.length)
      : subject,
    isAdmin: (session.roles ?? []).includes(ADMIN_ROLE),
  };
}

export async function requireViewer(): Promise<Viewer> {
  const viewer = await loadViewer();
  if (!viewer) {
    throw new Error("未登录");
  }
  return viewer;
}

/** server action 用：不是管理员就报错 */
export async function requireAdmin(): Promise<Viewer> {
  const viewer = await requireViewer();
  if (!viewer.isAdmin) {
    throw new Error("只有管理员能做这个操作");
  }
  return viewer;
}

/** 页面和 layout 用：不是管理员就当页面不存在，和菜单里看不到一致 */
export async function requireAdminPage(): Promise<Viewer> {
  const viewer = await loadViewer();
  if (!viewer?.isAdmin) {
    notFound();
  }
  return viewer;
}
