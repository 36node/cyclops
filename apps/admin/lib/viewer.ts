import "server-only";

import type { Viewer } from "@repo/services/deploy";

import { loadSession } from "@/stargate";

const LOCAL_PREFIX = "local:";
/** 有这个角色的账号是平台运维：能看集群监控、管命名空间 */
const OPS_ROLE = "admin";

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
    isOps: (session.roles ?? []).includes(OPS_ROLE),
  };
}

export async function requireViewer(): Promise<Viewer> {
  const viewer = await loadViewer();
  if (!viewer) {
    throw new Error("未登录");
  }
  return viewer;
}
