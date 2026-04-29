import { NextResponse } from "next/server";

import { SESSION_COOKIE_NAME } from "@/lib/session";

export const POST = async (request: Request) => {
  const formData = await request.formData();
  const username = String(formData.get("username") ?? "");
  // const password = String(formData.get("password") ?? "");

  // Demo auth: any username/password is accepted (including empty).
  // Use a fallback username so session cookie is always a non-empty string.
  const sessionValue = username.trim() || "local-user";

  // 检查实际请求协议，而不是 NODE_ENV，以支持 HTTP 的测试环境
  const protocol =
    request.headers.get("x-forwarded-proto") ||
    new URL(request.url).protocol.replace(":", "");
  const isSecure = protocol === "https";

  // 返回 JSON 响应而不是 redirect，避免容器环境中 request.url 返回内部地址
  const response = NextResponse.json({ success: true });
  response.cookies.set(SESSION_COOKIE_NAME, sessionValue, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: isSecure,
  });

  // avoid unused var lint if you later make password required
  // void password;

  return response;
};
