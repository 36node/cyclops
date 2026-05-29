"use server";

import { revalidatePath } from "next/cache";

import {
  type ApplicationVariableOverrides,
  redeployApplication,
} from "@/features/application";
import { createAction } from "@/lib/action";

function applicationPath(appId: string) {
  return `/applications/${appId}`;
}

function settingsPath(appId: string) {
  return `${applicationPath(appId)}/settings`;
}

export const saveApplicationVariablesAndDeployAction = createAction(
  async (input: { appId: string; overrides: ApplicationVariableOverrides }) => {
    const task = await redeployApplication({
      appId: input.appId,
      overrides: input.overrides,
    });
    revalidatePath(applicationPath(input.appId));
    revalidatePath(settingsPath(input.appId));
    return task;
  }
);

export const resetApplicationVariablesAndDeployAction = createAction(
  async (input: { appId: string }) => {
    const task = await redeployApplication({
      appId: input.appId,
      variableMode: "reset",
    });
    revalidatePath(applicationPath(input.appId));
    revalidatePath(settingsPath(input.appId));
    return task;
  }
);
