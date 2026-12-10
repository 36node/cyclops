import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  env: {
    CYCLOPS_AUTH_MODE: "stargate",
    LOCAL_USERNAME: "admin",
    CYCLOPS_ADMIN_ACCOUNT_IDS: ["account-1"],
  },
  get: vi.fn(),
}));
vi.mock("@repo/config", () => ({ env: state.env }));
vi.mock("@repo/stargate", () => ({
  getStargateClient: () => ({ accounts: { get: state.get } }),
  StargateApiError: class extends Error {
    status = 404;
  },
}));

import { getAccountRoles, getUserSafe, isAdminAccount } from "./user";

beforeEach(() => {
  state.env.CYCLOPS_AUTH_MODE = "stargate";
  state.get.mockReset().mockResolvedValue({
    id: "account-1",
    username: "alice",
    ns: null,
    active: true,
    phone: null,
    email: null,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
  });
});
it("grants admin by exact account ID, never by username", () => {
  expect(getAccountRoles("account-1")).toEqual(["admin"]);
  expect(getAccountRoles("admin")).toEqual([]);
  expect(getAccountRoles("account-10")).toEqual([]);
});
it("decides token owners' admin status the same way as sessions", () => {
  expect(isAdminAccount("account-1")).toBe(true);
  expect(isAdminAccount("admin")).toBe(false);
  state.env.CYCLOPS_AUTH_MODE = "local";
  expect(isAdminAccount("admin")).toBe(true);
  expect(isAdminAccount("account-1")).toBe(false);
});
it("maps the new account model to sidebar user information", async () => {
  expect(await getUserSafe("account-1")).toMatchObject({
    id: "account-1",
    username: "alice",
    name: "alice",
    ns: "",
    roles: ["admin"],
    createdAt: new Date("2026-12-01T00:00:00Z"),
  });
});
it("does not hide service outages as a missing account", async () => {
  state.get.mockRejectedValueOnce(new Error("offline"));
  await expect(getUserSafe("account-1")).rejects.toThrow("offline");
});
it("rejects disabled accounts", async () => {
  state.get.mockResolvedValueOnce({ active: false });
  expect(await getUserSafe("account-1")).toBeUndefined();
});
it("returns only the configured local user without requesting Stargate", async () => {
  state.env.CYCLOPS_AUTH_MODE = "local";
  expect(await getUserSafe("local:admin")).toMatchObject({
    username: "admin",
    roles: ["admin"],
  });
  expect(await getUserSafe("account-1")).toBeUndefined();
  expect(state.get).not.toHaveBeenCalled();
});
