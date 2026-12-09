import { describe, expect, it } from "vitest";

import { findPrefix, prefixesOverlap, tokenAllows } from "./namespace-rules";

describe("命名空间模式的规则（ADR-0011）", () => {
  it("命名空间落在模式里：以前缀开头、后面还有字符、整个名字合法", () => {
    const prefixes = ["my-app-pr-", "other-"];
    expect(findPrefix(prefixes, "my-app-pr-22")).toBe("my-app-pr-");
    expect(findPrefix(prefixes, "my-app-pr-")).toBeNull();
    expect(findPrefix(prefixes, "my-app-pr-22-")).toBeNull();
    expect(findPrefix(prefixes, `my-app-pr-${"x".repeat(60)}`)).toBeNull();
    expect(findPrefix(prefixes, "my-app-uat")).toBeNull();
  });

  it("互为前缀的模式算重叠", () => {
    expect(prefixesOverlap("my-app-", "my-app-pr-")).toBe(true);
    expect(prefixesOverlap("my-app-pr-", "my-app-")).toBe(true);
    expect(prefixesOverlap("my-app-pr-", "my-app-qa-")).toBe(false);
  });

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

    it("模式放行匹配的命名空间，别的集群、别的前缀不行", () => {
      const scopes = ["k8s/my-app-pr-*"];
      expect(tokenAllows(scopes, "k8s", "my-app-pr-22")).toBe(true);
      expect(tokenAllows(scopes, "k8s", "my-app-pr-")).toBe(false);
      expect(tokenAllows(scopes, "k8s", "my-app-uat")).toBe(false);
      expect(tokenAllows(scopes, "other", "my-app-pr-22")).toBe(false);
    });

    it("写坏的模式不放行任何东西", () => {
      expect(tokenAllows(["k8s/*"], "k8s", "my-app")).toBe(false);
      expect(tokenAllows(["k8s/my-app*"], "k8s", "my-app-1")).toBe(false);
    });
  });
});
