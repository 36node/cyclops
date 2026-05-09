"use server";

import { createAction } from "@/lib/action";
import { decryptPasswordFields } from "@/lib/password-transport.server";
import { signIn } from "@/stargate";
import type { LoginFormData } from "./schema";

export const loginAction = createAction(async (raw: LoginFormData) => {
  const data = await decryptPasswordFields(raw, "password");
  const { login, password, from } = data;
  await signIn({ login, password }, { from, rememberMe: true });
});
