"use server";

import { env } from "@repo/config";
import { NextLocalAuth, NextStargate } from "@repo/next-stargate";
import { getAccountRoles } from "@repo/services/auth";

const pages = {
  login: "/sign-in",
  loginRedirect: "/",
};

function createAuth() {
  if (env.CYCLOPS_AUTH_MODE === "local") {
    return NextLocalAuth({
      username: env.LOCAL_USERNAME,
      password: env.LOCAL_PASSWORD,
      pages,
      session: {
        subject: `local:${env.LOCAL_USERNAME}`,
        ns: process.env.KUBE_NAMESPACE ?? "cyclops",
        type: "user",
        permissions: ["*"],
        roles: ["admin"],
        groups: [],
      },
    });
  }

  return NextStargate({
    endpoint: env.STARGATE_ENDPOINT,
    apiKey: env.STARGATE_API_KEY,
    origin: env.CYCLOPS_ORIGIN,
    ns: env.STARGATE_NAMESPACE,
    getRoles: getAccountRoles,
    pages,
  });
}

export const {
  loadSession,
  signIn,
  signOut,
  ensureSession,
  handleAuthCallback,
  getLoginUserId,
} = createAuth();
