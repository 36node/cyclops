"use server";

import { revalidatePath } from "next/cache";

import {
  type ApplicationVariableOverrides,
  redeployApplication,
} from "@/features/application";
import { createAction } from "@/lib/action";

function applicationPath(site: string) {
  return `/applications/${site}`;
}

function settingsPath(site: string) {
  return `${applicationPath(site)}/settings`;
}

export const saveApplicationVariablesAndDeployAction = createAction(
  async (input: { overrides: ApplicationVariableOverrides; site: string }) => {
    const task = await redeployApplication({
      overrides: input.overrides,
      site: input.site,
    });
    revalidatePath(applicationPath(input.site));
    revalidatePath(settingsPath(input.site));
    return task;
  }
);

export const resetApplicationVariablesAndDeployAction = createAction(
  async (input: { site: string }) => {
    const task = await redeployApplication({
      site: input.site,
      variableMode: "reset",
    });
    revalidatePath(applicationPath(input.site));
    revalidatePath(settingsPath(input.site));
    return task;
  }
);
