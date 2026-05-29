"use server";

import { revalidatePath } from "next/cache";

import { regenerateApplicationHook } from "@/features/application";
import { createAction } from "@/lib/action";

export const regenerateApplicationWebHookAction = createAction(
  async (input: { appId: string }) => {
    const hook = await regenerateApplicationHook(input.appId);
    revalidatePath(`/applications/${input.appId}/settings/web-hook`);
    return hook;
  }
);
