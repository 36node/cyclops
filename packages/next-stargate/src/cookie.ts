import { cookies } from "next/headers";

export const RefreshTokenCookieKey = "s-refresh";
export const TokenCookieKey = "s-token";
export const CookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
};

async function setSessionTokenCookie(
  token: string,
  tokenExpireAt: Date,
  secure?: boolean
): Promise<void> {
  (await cookies()).set(TokenCookieKey, token, {
    secure,
    expires: tokenExpireAt,
    ...CookieOptions,
  });
}

async function getSessionTokenFromCookie() {
  return (await cookies()).get(TokenCookieKey)?.value;
}

async function clearSessionCookies() {
  const cookieStore = await cookies();
  cookieStore.delete(TokenCookieKey);
  cookieStore.delete(RefreshTokenCookieKey);
}

export {
  setSessionTokenCookie,
  getSessionTokenFromCookie,
  clearSessionCookies,
};
