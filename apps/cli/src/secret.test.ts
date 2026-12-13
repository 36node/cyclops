import { describe, expect, it } from "vitest";

import { resolveScope } from "./secret";

describe("secret 的定位方式", () => {
  it("个人令牌：集群 + 命名空间 + 应用名称", () => {
    const scope = resolveScope({
      cluster: "k8s",
      namespace: "my-ns",
      app: "web",
    });
    expect(scope.locator).toEqual({
      cluster: "k8s",
      namespace: "my-ns",
      app: "web",
    });
  });

  it("不带 --app 拒绝共享 Secrets", () => {
    expect(() => resolveScope({ cluster: "k8s" })).toThrow("--app");
    expect(resolveScope({ cluster: "k8s", app: "web" }).locator).toEqual({
      cluster: "k8s",
      app: "web",
    });
  });

  it("缺 --cluster 时拒绝定位", () => {
    expect(() => resolveScope({ app: "web" })).toThrow("--cluster");
  });
});
