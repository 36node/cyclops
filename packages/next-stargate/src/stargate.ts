import { createNextStargate } from "@36node/next-stargate";
import { redirect } from "next/navigation";
import type { NextRequest, NextResponse } from "next/server";
import { NextResponse as ResponseFactory } from "next/server";
import { cache } from "react";

import type { Session, SignInParams, SignInState } from "./types";

export type StargateConfig = {
  endpoint: string;
  apiKey: string;
  origin: string;
  ns?: string;
  getRoles: (accountId: string) => string[] | Promise<string[]>;
  pages: { login: string; loginRedirect: string };
};

function redirectPath(value: unknown, fallback: string): string {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  ) {
    return fallback;
  }
  return value;
}

export function NextStargate({ getRoles, pages, ...options }: StargateConfig) {
  const stargate = createNextStargate({ ...options, loginPath: pages.login });

  const loadSession = cache(
    async (_response?: NextResponse): Promise<Session | undefined> => {
      const session = await stargate.getSession();
      if (!session) {
        return;
      }
      return {
        id: session.sessionId,
        subject: session.accountId,
        ns: session.ns ?? undefined,
        roles: await getRoles(session.accountId),
        type: "user",
      };
    }
  );

  async function signIn(params: SignInParams, state?: SignInState) {
    if (typeof params === "string") {
      throw new Error("未配置第三方登录");
    }
    await stargate.signIn(params);
    redirect(redirectPath(state?.from, pages.loginRedirect));
  }
  async function signOut() {
    await stargate.signOut();
    redirect(pages.login);
  }
  async function ensureSession() {
    const session = await loadSession();
    if (!session) {
      redirect(pages.login);
    }
    return session;
  }
  async function getLoginUserId() {
    return (await ensureSession()).subject;
  }
  // biome-ignore lint/suspicious/useAwait: Match the local auth adapter interface.
  async function handleAuthCallback(req: NextRequest) {
    return ResponseFactory.redirect(new URL(pages.login, req.nextUrl.origin));
  }
  return {
    loadSession,
    signIn,
    signOut,
    ensureSession,
    getLoginUserId,
    handleAuthCallback,
  };
}
