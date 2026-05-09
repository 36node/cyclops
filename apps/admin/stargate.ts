"use server";

import type { JwtVerifyConfig } from "@repo/next-stargate";
import { NextStargate } from "@repo/next-stargate";
import { auth } from "@repo/services/auth/client";
import { env } from "@repo/services/env";

function resolveJwt(): JwtVerifyConfig {
  if (env.STARGATE_JWT_PUBLIC_KEY) {
    return { algorithm: "RS256", publicKey: env.STARGATE_JWT_PUBLIC_KEY };
  }

  return { algorithm: "HS256", secret: env.STARGATE_JWT_SECRET };
}

export const {
  loadSession,
  signIn,
  signOut,
  ensureSession,
  handleAuthCallback,
  getLoginUserId,
} = NextStargate({
  auth,
  jwt: resolveJwt(),
  pages: {
    login: "/sign-in",
    loginRedirect: "/",
  },
  providers: [],
});
