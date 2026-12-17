"use server";

import {
  assertDeploymentAccess,
  assertTargetAccess,
  createEnvironment,
  deleteEnvironment,
  deleteTargetSecrets,
  describeInstance,
  ensureDeployListener,
  getDeployment,
  getTargetSecretContext,
  getTargetSecrets,
  type LogsInput,
  readLogs,
  revokeEnvironment,
  rotateEnvironmentCredential,
  runServiceAction,
  type ServiceActionInput,
  setTargetSecrets,
  type TargetRef,
} from "@repo/services/deploy";
import { revalidatePath } from "next/cache";
import { RedirectType, redirect } from "next/navigation";

import { createAction } from "@/lib/action";
import { requireAdmin, requireViewer } from "@/lib/viewer";
import { loadSession } from "@/stargate";

/** 按应用所属的命名空间校验部署记录的访问权限。 */
export const getDeploymentAction = createAction(async (id: string) => {
  await assertDeploymentAccess(await requireViewer(), id);
  return await getDeployment(id);
});

/** 集群凭证：只有管理员能管 */
async function requireAdminOperator(): Promise<string> {
  await requireAdmin();
  return await requireOperator();
}

async function requireOperator(): Promise<string> {
  const session = await loadSession();
  if (!session) {
    throw new Error("未登录");
  }
  await ensureDeployListener();
  return session.subject;
}

async function requireTargetOperator(ref: TargetRef): Promise<string> {
  await assertTargetAccess(await requireViewer(), ref);
  return await requireOperator();
}

/** 重启、扩缩容、CronJob 暂停 / 恢复 */
export const serviceAction = createAction(async (input: ServiceActionInput) => {
  await runServiceAction(input, await requireTargetOperator(input));
});

export const describeInstanceAction = createAction(
  async (input: TargetRef & { instance: string }) => {
    await requireTargetOperator(input);
    return await describeInstance(input);
  }
);

/** 取最近的日志。界面按固定间隔重新取，不保持长连接 */
export const readLogsAction = createAction(async (input: LogsInput) => {
  await requireTargetOperator(input);
  const lines: string[] = [];
  await readLogs({ ...input, followSeconds: 0 }, (line) => lines.push(line));
  return lines;
});

// ─── Secret：值在浏览器里用集群公钥加密，这里只经手密文 ──────────────────────────

export const getTargetSecretsAction = createAction(async (ref: TargetRef) => {
  await requireTargetOperator(ref);
  return await getTargetSecrets(ref);
});

export const getTargetSecretContextAction = createAction(
  async (ref: TargetRef) => {
    await requireTargetOperator(ref);
    return await getTargetSecretContext(ref);
  }
);

export const setTargetSecretsAction = createAction(
  async (input: TargetRef & { items: unknown[] }) => {
    const { items, ...ref } = input;
    const operator = await requireTargetOperator(ref);
    return await setTargetSecrets(ref, items, operator);
  }
);

export const deleteTargetSecretsAction = createAction(
  async (input: TargetRef & { names: string[] | "all" }) => {
    const { names, ...ref } = input;
    const operator = await requireTargetOperator(ref);
    return await deleteTargetSecrets(ref, names, operator);
  }
);

// ─── 接入管理：集群凭证 ────────────────────────────────────────

export const createEnvironmentAction = createAction(
  async (input: { id: string }) => {
    const operator = await requireAdminOperator();
    const credential = await createEnvironment(
      { ...input, type: "helm" },
      operator
    );
    revalidatePath("/deploy/environments");
    return credential;
  }
);

export const rotateEnvironmentAction = createAction(async (id: string) => {
  const operator = await requireAdminOperator();
  const credential = await rotateEnvironmentCredential(id, operator);
  revalidatePath("/deploy/environments");
  return credential;
});

export const revokeEnvironmentAction = createAction(async (id: string) => {
  await revokeEnvironment(id, await requireAdminOperator());
  revalidatePath("/deploy/environments");
});

export const deleteEnvironmentAction = createAction(
  async (input: { id: string; confirmation: string }) => {
    await deleteEnvironment(await requireAdmin(), input);
    revalidatePath("/clusters");
    revalidatePath("/deploy/environments");
    redirect("/clusters", RedirectType.replace);
  }
);
