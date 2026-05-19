"use server";

import { revalidatePath } from "next/cache";

import {
  type ApplicationServiceActionInput,
  disableCronJobApplicationService,
  enableCronJobApplicationService,
  restartApplicationService,
  stopApplicationService,
} from "@/features/application";
import { createAction } from "@/lib/action";

function applicationPath(site: string) {
  return `/applications/${site}`;
}

export const stopApplicationServiceAction = createAction(
  async (input: ApplicationServiceActionInput) => {
    await stopApplicationService(input);
    revalidatePath(applicationPath(input.site));
  }
);

export const restartApplicationServiceAction = createAction(
  async (input: ApplicationServiceActionInput) => {
    await restartApplicationService(input);
    revalidatePath(applicationPath(input.site));
  }
);

export const enableCronJobApplicationServiceAction = createAction(
  async (input: ApplicationServiceActionInput) => {
    await enableCronJobApplicationService(input);
    revalidatePath(applicationPath(input.site));
  }
);

export const disableCronJobApplicationServiceAction = createAction(
  async (input: ApplicationServiceActionInput) => {
    await disableCronJobApplicationService(input);
    revalidatePath(applicationPath(input.site));
  }
);
