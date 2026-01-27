import { NextResponse } from "next/server";

import { SESSION_COOKIE_NAME } from "@/lib/session";

export const POST = async (request: Request) => {
  const formData = await request.formData();
  const username = String(formData.get("username") ?? "");
  // const password = String(formData.get("password") ?? "");

  // Demo auth: any username/password is accepted (including empty).
  // Use a fallback username so session cookie is always a non-empty string.
  const sessionValue = username.trim() || "local-user";

  const response = NextResponse.redirect(new URL("/", request.url));
  response.cookies.set(SESSION_COOKIE_NAME, sessionValue, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
  });

  // avoid unused var lint if you later make password required
  // void password;

  return response;
};
