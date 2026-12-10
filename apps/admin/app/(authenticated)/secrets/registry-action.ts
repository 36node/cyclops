"use server";

import {
  deleteAccountRegistry,
  ensureDeployListener,
  saveAccountRegistry,
} from "@repo/services/deploy";
import { revalidatePath } from "next/cache";

import { createAction } from "@/lib/action";
import { requireViewer } from "@/lib/viewer";

export const saveRegistryAction = createAction(async (input: unknown) => {
  const viewer = await requireViewer();
  await ensureDeployListener();
  await saveAccountRegistry(viewer, input);
  revalidatePath("/secrets");
});
export const removeRegistryAction = createAction(async (host: string) => {
  const viewer = await requireViewer();
  await ensureDeployListener();
  await deleteAccountRegistry(viewer, host);
  revalidatePath("/secrets");
});
