"use server";

import type { JwtVerifyConfig } from "@repo/next-stargate";
import { NextLocalAuth, NextStargate } from "@repo/next-stargate";
import { auth } from "@repo/services/auth/client";
import { env } from "@repo/services/env";

const pages = {
  login: "/sign-in",
  loginRedirect: "/",
};

function resolveJwt(): JwtVerifyConfig {
  if (env.STARGATE_JWT_PUBLIC_KEY) {
    return { algorithm: "RS256", publicKey: env.STARGATE_JWT_PUBLIC_KEY };
  }

  return { algorithm: "HS256", secret: env.STARGATE_JWT_SECRET };
}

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
    auth,
    jwt: resolveJwt(),
    pages,
    providers: [],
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
