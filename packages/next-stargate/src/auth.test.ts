import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  origin: "http://cyclops.test",
  set: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: () => ({
    get: (name: string) => {
      const value = state.jar.get(name);
      return value === undefined ? undefined : { value };
    },
    set: (name: string, value: string, options: unknown) => {
      state.jar.set(name, value);
      state.set(name, value, options);
    },
    delete: (name: string) => state.jar.delete(name),
  }),
  headers: () => new Headers({ origin: state.origin }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));

import { NextLocalAuth } from "./local";
import { NextStargate } from "./stargate";

const tokens = {
  accountId: "account-1",
  sessionId: "session-1",
  ns: "cyclops",
  accessToken: "access-secret",
  accessTokenExpiresAt: "2030-01-01T00:00:00Z",
  refreshKey: "refresh-secret",
  refreshExpiresAt: "2030-02-01T00:00:00Z",
};
const fetchMock = vi.fn<typeof fetch>();
function remoteAuth(admin = false) {
  return NextStargate({
    endpoint: "http://auth.test",
    apiKey: "service-secret",
    origin: "http://cyclops.test",
    ns: "cyclops",
    getRoles: (id) => (admin && id === "account-1" ? ["admin"] : []),
    pages: { login: "/sign-in", loginRedirect: "/" },
  });
}
beforeEach(() => {
  state.jar.clear();
  state.set.mockClear();
  state.origin = "http://cyclops.test";
  fetchMock
    .mockReset()
    .mockImplementation(() => Promise.resolve(Response.json(tokens)));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("Stargate 0.3.0", () => {
  it("logs in through v1 and stores only the refresh key", async () => {
    await expect(
      remoteAuth().signIn(
        { login: "alice", password: "password" },
        { from: "//evil.test" }
      )
    ).rejects.toThrow("redirect:/");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://auth.test/v1/auth/login",
      expect.objectContaining({
        method: "POST",
        cache: "no-store",
        headers: expect.objectContaining({
          "x-api-key": "service-secret",
          "x-auth-ns": "cyclops",
        }),
        body: JSON.stringify({ login: "alice", password: "password" }),
      })
    );
    expect([...state.jar.values()]).toEqual(["refresh-secret"]);
    expect(state.set).toHaveBeenCalledWith(
      expect.any(String),
      "refresh-secret",
      expect.objectContaining({ httpOnly: true, sameSite: "lax", path: "/" })
    );
  });
  it("rejects mutations from a different origin before sending credentials", async () => {
    state.origin = "http://evil.test";
    await expect(
      remoteAuth().signIn({ login: "alice", password: "password" })
    ).rejects.toThrow("Origin");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("maps stable IDs and grants only explicitly configured roles", async () => {
    const auth = remoteAuth();
    await expect(
      auth.signIn({ login: "alice", password: "password" })
    ).rejects.toThrow("redirect:/");
    expect(await auth.loadSession()).toMatchObject({
      id: "session-1",
      subject: "account-1",
      roles: [],
    });
    expect(await remoteAuth(true).loadSession()).toMatchObject({
      roles: ["admin"],
    });
  });
  it("distinguishes a revoked session from a service failure", async () => {
    const auth = remoteAuth();
    await expect(
      auth.signIn({ login: "alice", password: "password" })
    ).rejects.toThrow("redirect:/");
    fetchMock.mockResolvedValueOnce(
      Response.json({ error: { code: "REFRESH_INVALID" } }, { status: 401 })
    );
    expect(await auth.loadSession()).toBeUndefined();
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await expect(auth.loadSession()).rejects.toThrow("Stargate request failed");
  });
  it("revokes the remote session and clears the cookie on logout", async () => {
    const auth = remoteAuth();
    await expect(
      auth.signIn({ login: "alice", password: "password" })
    ).rejects.toThrow("redirect:/");
    fetchMock
      .mockResolvedValueOnce(Response.json(tokens))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(auth.signOut()).rejects.toThrow("redirect:/sign-in");
    expect(fetchMock).toHaveBeenLastCalledWith(
      "http://auth.test/v1/auth/logout",
      expect.objectContaining({
        headers: expect.objectContaining({
          authorization: "Bearer access-secret",
        }),
      })
    );
    expect([...state.jar.values()]).toEqual([""]);
  });
});

it("local login, verification and logout need no Stargate requests", async () => {
  const auth = NextLocalAuth({
    username: "admin",
    password: "local-password",
    session: { subject: "local:admin", roles: ["admin"] },
    pages: { login: "/sign-in", loginRedirect: "/" },
  });
  await expect(
    auth.signIn({ login: "admin", password: "wrong" })
  ).rejects.toThrow("AUTH_FAILED");
  await expect(
    auth.signIn({ login: "admin", password: "local-password" })
  ).rejects.toThrow("redirect:/");
  expect(await auth.loadSession()).toMatchObject({
    subject: "local:admin",
    roles: ["admin"],
  });
  await expect(auth.signOut()).rejects.toThrow("redirect:/sign-in");
  expect(await auth.loadSession()).toBeUndefined();
  expect(fetchMock).not.toHaveBeenCalled();
});
