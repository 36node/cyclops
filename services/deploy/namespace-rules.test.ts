import { describe, expect, it } from "vitest";

import { tokenAllows } from "./namespace-rules";

describe("令牌范围", () => {
  it("空范围放行（权限另按账号算）", () => {
    expect(tokenAllows([], "k8s", "anything")).toBe(true);
  });

  it("精确的命名空间只放行它自己", () => {
    const scopes = ["k8s/my-app-uat"];
    expect(tokenAllows(scopes, "k8s", "my-app-uat")).toBe(true);
    expect(tokenAllows(scopes, "k8s", "my-app-uat-2")).toBe(false);
    expect(tokenAllows(scopes, "other", "my-app-uat")).toBe(false);
  });

  it("旧模式范围不再放行任何派生命名空间", () => {
    const scopes = ["k8s/my-app-pr-*"];
    expect(tokenAllows(scopes, "k8s", "my-app-pr-22")).toBe(false);
    expect(tokenAllows(scopes, "k8s", "my-app-pr-")).toBe(false);
    expect(tokenAllows(scopes, "k8s", "my-app-uat")).toBe(false);
    expect(tokenAllows(scopes, "other", "my-app-pr-22")).toBe(false);
  });

  it("写坏的模式不放行任何东西", () => {
    expect(tokenAllows(["k8s/*"], "k8s", "my-app")).toBe(false);
    expect(tokenAllows(["k8s/my-app*"], "k8s", "my-app-1")).toBe(false);
  });
});
