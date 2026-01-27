import { NextResponse } from "next/server";

import { SESSION_COOKIE_NAME } from "@/lib/session";

export const POST = (request: Request) => {
  const response = NextResponse.redirect(new URL("/sign-in", request.url));
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 0,
  });
  return response;
};
