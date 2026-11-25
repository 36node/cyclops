"use server";

import {
  createDeployment,
  ensureDeployListener,
  getDeployment,
} from "@repo/services/deploy";
import { revalidatePath } from "next/cache";

import { createAction } from "@/lib/action";
import { loadSession } from "@/stargate";

export type DeployActionInput = {
  appId: string;
  version?: string;
  environmentId: string;
  profile: string;
  action: "deploy" | "uninstall";
};

export const createDeploymentAction = createAction(
  async (input: DeployActionInput) => {
    const session = await loadSession();
    if (!session) {
      throw new Error("未登录");
    }
    await ensureDeployListener();
    const deployment = await createDeployment({
      ...input,
      operator: session.subject,
    });
    revalidatePath("/deploy/apps");
    return deployment;
  }
);

export const getDeploymentAction = createAction(async (id: string) => {
  const session = await loadSession();
  if (!session) {
    throw new Error("未登录");
  }
  return await getDeployment(id);
});
