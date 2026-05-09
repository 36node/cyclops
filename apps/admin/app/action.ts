"use server";

import { signOut } from "@/stargate";

export async function logoutAction() {
  try {
    await signOut();
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") {
      throw error;
    }
    throw error;
  }
}
