import { cookies } from "next/headers";

export const SESSION_COOKIE_NAME = "admin_session";

export type AdminSession = {
  userId: string;
  username: string;
  orgId: string;
};

export const getAdminSession = async (): Promise<AdminSession | null> => {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (!raw) {
    return null;
  }

  // For this simple auth, cookie value is the username.
  const username = raw;

  return {
    userId: username,
    username,
    orgId: "local",
  };
};
