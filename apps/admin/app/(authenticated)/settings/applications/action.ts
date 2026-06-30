"use server";

import { getUserSafe } from "@repo/services/auth";
import { ApplicationConfigInvalidError } from "@repo/services/cyclops";
import { revalidatePath } from "next/cache";

import {
  type ApplicationConfig,
  type ApplicationConfigOperator,
  createApplication,
  deleteApplication,
  updateApplication,
} from "@/features/application";
import { createAction } from "@/lib/action";
import { loadSession } from "@/stargate";

async function getOperator(): Promise<ApplicationConfigOperator> {
  const session = await loadSession();
  if (!session) {
    throw new Error("请先登录");
  }

  const user = await getUserSafe(session.subject);
  if (!user) {
    throw new Error("当前用户不存在或已失效");
  }

  return {
    id: session.subject,
    name: user.name || user.username || session.subject,
  };
}

function parseApplicationJson(json: string): ApplicationConfig {
  try {
    return JSON.parse(json) as ApplicationConfig;
  } catch {
    throw new ApplicationConfigInvalidError(
      { root: "JSON 格式错误" },
      "JSON 格式错误"
    );
  }
}

function revalidateApplicationSettings() {
  revalidatePath("/settings/applications");
  revalidatePath("/", "layout");
}

export const createApplicationConfigAction = createAction(
  async (input: { json: string }) => {
    const operator = await getOperator();
    const application = await createApplication(
      parseApplicationJson(input.json),
      operator
    );
    revalidateApplicationSettings();
    return application;
  }
);

export const updateApplicationConfigAction = createAction(
  async (input: { id: string; json: string }) => {
    const operator = await getOperator();
    const application = await updateApplication(
      input.id,
      parseApplicationJson(input.json),
      operator
    );
    revalidateApplicationSettings();
    return application;
  }
);

export const deleteApplicationConfigAction = createAction(
  async (input: { id: string }) => {
    const operator = await getOperator();
    await deleteApplication(input.id, operator);
    revalidateApplicationSettings();
  }
);
