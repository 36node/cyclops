import "server-only";

import { loadSession } from "@/stargate";

type Session = NonNullable<Awaited<ReturnType<typeof loadSession>>>;

export type SessionGate =
  | { ok: true; session: Session }
  | { ok: false; response: Response };

function unauthorizedResponse(): Response {
  return new Response(
    JSON.stringify({ code: "UNAUTHORIZED", error: "Unauthorized" }),
    {
      headers: { "Content-Type": "application/json; charset=utf-8" },
      status: 401,
    }
  );
}

export async function requireSession(): Promise<SessionGate> {
  const session = await loadSession();
  if (!session) {
    return { ok: false, response: unauthorizedResponse() };
  }
  return { ok: true, session };
}
