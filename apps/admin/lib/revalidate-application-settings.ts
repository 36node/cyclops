import "server-only";

import { revalidatePath } from "next/cache";

export function revalidateApplicationSettings(): void {
  revalidatePath("/settings/applications");
  revalidatePath("/", "layout");
}
