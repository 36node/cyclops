"use server";

import { revalidatePath } from "next/cache";

import {
  type ApplicationServiceActionInput,
  type DeployApplicationInput,
  deployApplication,
  disableCronJobApplicationService,
  enableCronJobApplicationService,
  redeployApplication,
  restartApplicationService,
  stopApplicationService,
  type UninstallApplicationInput,
  uninstallApplication,
} from "@/features/application";
import { createAction } from "@/lib/action";

function applicationPath(appId: string) {
  return `/applications/${appId}`;
}

export const stopApplicationServiceAction = createAction(
  async (input: ApplicationServiceActionInput) => {
    await stopApplicationService(input);
    revalidatePath(applicationPath(input.appId));
  }
);

export const deployApplicationAction = createAction(
  async (input: DeployApplicationInput) => {
    const task = await deployApplication(input);
    revalidatePath(applicationPath(input.appId));
    return task;
  }
);

export const redeployApplicationAction = createAction(
  async (input: DeployApplicationInput) => {
    const task = await redeployApplication(input);
    revalidatePath(applicationPath(input.appId));
    return task;
  }
);

export const uninstallApplicationAction = createAction(
  async (input: UninstallApplicationInput) => {
    const task = await uninstallApplication(input);
    revalidatePath(applicationPath(input.appId));
    return task;
  }
);

export const restartApplicationServiceAction = createAction(
  async (input: ApplicationServiceActionInput) => {
    await restartApplicationService(input);
    revalidatePath(applicationPath(input.appId));
  }
);

export const enableCronJobApplicationServiceAction = createAction(
  async (input: ApplicationServiceActionInput) => {
    await enableCronJobApplicationService(input);
    revalidatePath(applicationPath(input.appId));
  }
);

export const disableCronJobApplicationServiceAction = createAction(
  async (input: ApplicationServiceActionInput) => {
    await disableCronJobApplicationService(input);
    revalidatePath(applicationPath(input.appId));
  }
);
