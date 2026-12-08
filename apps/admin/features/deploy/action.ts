"use server";

import {
  assertDeploymentAccess,
  assertTargetAccess,
  createDeployment,
  createEnvironment,
  deleteTargetSecrets,
  describeInstance,
  ensureDeployListener,
  getDeployment,
  getTargetSecrets,
  issueAppToken,
  type LogsInput,
  listSecretClusters,
  readLogs,
  revokeAppToken,
  revokeEnvironment,
  rotateEnvironmentCredential,
  runServiceAction,
  type ServiceActionInput,
  setTargetSecrets,
  setTargetVariables,
  type TargetRef,
} from "@repo/services/deploy";
import { revalidatePath } from "next/cache";

import { createAction } from "@/lib/action";
import { requireAdmin, requireViewer } from "@/lib/viewer";
import { loadSession } from "@/stargate";

export type DeployActionInput = {
  appId: string;
  version?: string;
  environmentId: string;
  profile: string;
  action: "deploy" | "uninstall";
};

/** 「用 .cyclops/ 发布的应用」页面直接部署：能部署到任意集群，只给管理员 */
export const createDeploymentAction = createAction(
  async (input: DeployActionInput) => {
    const operator = await requireAdminOperator();
    const deployment = await createDeployment({ ...input, operator });
    revalidatePath("/deploy/apps");
    return deployment;
  }
);

/** 应用管理页面也用：只能看自己能用的命名空间里的应用的部署记录 */
export const getDeploymentAction = createAction(async (id: string) => {
  await assertDeploymentAccess(await requireViewer(), id);
  return await getDeployment(id);
});

/** 集群凭证和应用 token：只有管理员能管 */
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

/**
 * 下面这些 action 应用管理页面（/apps）和「用 .cyclops/ 发布的应用」页面共用：
 * 普通账号只能操作自己能用的命名空间里的应用，管理员不限
 */
async function requireTargetOperator(
  ref: Parameters<typeof assertTargetAccess>[1]
): Promise<string> {
  await assertTargetAccess(await requireViewer(), ref);
  return await requireOperator();
}

const targetPath = (ref: TargetRef) =>
  `/deploy/apps/${ref.appId}/${ref.environmentId}/${ref.profile}`;

/** 重启、扩缩容、CronJob 暂停 / 恢复 */
export const serviceAction = createAction(async (input: ServiceActionInput) => {
  await runServiceAction(input, await requireTargetOperator(input));
  revalidatePath(targetPath(input));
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

/** 只在「用 .cyclops/ 发布的应用」的详情页用，只给管理员 */
export const saveVariablesAction = createAction(
  async (input: TargetRef & { values: Record<string, string> }) => {
    const operator = await requireAdminOperator();
    const { values, ...ref } = input;
    const variables = await setTargetVariables(ref, values, operator);
    revalidatePath(targetPath(ref));
    return variables;
  }
);

// ─── Secret：值在浏览器里用集群公钥加密，这里只经手密文 ──────────────────────────

export const getTargetSecretsAction = createAction(async (ref: TargetRef) => {
  await requireTargetOperator(ref);
  return await getTargetSecrets(ref);
});

export const listSecretClustersAction = createAction(
  async (ref: Pick<TargetRef, "appId" | "profile">) => {
    await requireTargetOperator(ref);
    return await listSecretClusters(ref);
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

// ─── 接入管理：集群凭证、应用 token ────────────────────────────────────────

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

export const issueAppTokenAction = createAction(
  async (input: { appId: string; clusters: string[] }) => {
    const token = await issueAppToken(
      input.appId,
      input.clusters,
      await requireAdminOperator()
    );
    revalidatePath("/deploy/environments");
    return token;
  }
);

export const revokeAppTokenAction = createAction(async (appId: string) => {
  await revokeAppToken(appId, await requireAdminOperator());
  revalidatePath("/deploy/environments");
});
