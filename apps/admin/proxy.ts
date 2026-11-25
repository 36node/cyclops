import { type NextRequest, NextResponse } from "next/server";

import { loadSession } from "./stargate";

const publicPagePrefixes = ["/sign-in", "/hello", "/health"];
const apiRoutePrefixes = [
  "/api/hooks",
  "/api/settings/applications",
  "/api/deploy",
  "/api/mqtt",
];

function matchesRoutePrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function isPublicPage(pathname: string): boolean {
  return (
    publicPagePrefixes.some((path) => matchesRoutePrefix(pathname, path)) ||
    apiRoutePrefixes.some((path) => matchesRoutePrefix(pathname, path))
  );
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (isPublicPage(pathname)) {
    return NextResponse.next();
  }

  const response = NextResponse.next();
  const isApiRoute = pathname.startsWith("/api");

  try {
    const session = await loadSession(response);

    if (!session) {
      if (isApiRoute) {
        return NextResponse.json({ error: "未授权" }, { status: 401 });
      }

      const loginUrl = new URL("/sign-in", request.url);
      loginUrl.searchParams.set("from", pathname);
      return NextResponse.redirect(loginUrl);
    }

    return response;
  } catch (error) {
    console.error("[Proxy] 会话验证失败:", error);

    if (isApiRoute) {
      return NextResponse.json({ error: "授权验证失败" }, { status: 401 });
    }

    const loginUrl = new URL("/sign-in", request.url);
    loginUrl.searchParams.set("from", pathname);
    return NextResponse.redirect(loginUrl);
  }
}

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    "/((?!_next|hello|health|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes
    "/(api|trpc)(.*)",
  ],
};
