"use server";

import { revalidatePath } from "next/cache";

import { regenerateApplicationHook } from "@/features/application";
import { createAction } from "@/lib/action";

export const regenerateApplicationWebHookAction = createAction(
  async (input: { site: string }) => {
    const hook = await regenerateApplicationHook(input.site);
    revalidatePath(`/applications/${input.site}/settings/web-hook`);
    return hook;
  }
);
