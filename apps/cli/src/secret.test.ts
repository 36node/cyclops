import { describe, expect, it } from "vitest";

import { resolveScope } from "./secret";

describe("secret 的定位方式", () => {
  it("个人令牌：集群 + 命名空间 + 应用名称", () => {
    const scope = resolveScope({
      cluster: "k8s",
      namespace: "my-ns",
      app: "web",
    });
    expect(scope.path).toBe("/api/deploy/secrets");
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

  it("带 --profile 走应用 token 的接口，加密上下文用返回的目标", () => {
    const scope = resolveScope({
      cluster: "k8s",
      app: "my-app",
      profile: "uat",
    });
    expect(scope.path).toBe("/api/deploy/targets/secrets");
    expect(scope.locator).toEqual({
      appId: "my-app",
      environmentId: "k8s",
      profile: "uat",
    });
    const view = scope.toView({
      environmentId: "k8s",
      online: true,
      publicKey: "pk",
      publicKeyFingerprint: "fp",
      target: { release: "my-app-uat", namespace: "my-app-uat" },
      entries: [],
    } as never);
    expect(view.seal).toEqual({
      envId: "k8s",
      appId: "my-app",
      namespace: "my-app-uat",
      release: "my-app-uat",
    });
  });

  it("缺 --cluster、--profile 和 --namespace 混用都报错", () => {
    expect(() => resolveScope({ app: "web" })).toThrow("--cluster");
    expect(() => resolveScope({ cluster: "k8s", profile: "uat" })).toThrow(
      "--app"
    );
    expect(() =>
      resolveScope({
        cluster: "k8s",
        app: "a",
        profile: "uat",
        namespace: "ns",
      })
    ).toThrow("不能一起用");
  });
});
