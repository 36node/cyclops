import { DeployType, type Release } from "@repo/db";
import { describe, expect, it } from "vitest";

import { assertScope, checkMqttAcl, type DeployScope } from "./access";
import { buildDeployTarget } from "./deployment";
import {
  DeployForbiddenError,
  ProfileNotFoundError,
  ReleaseInvalidError,
} from "./errors";
import { applicableOverrides, setValuePath } from "./variables";

function release(overrides: Partial<Release> = {}): Release {
  return {
    id: "rel_1",
    appId: "sample-app",
    version: "1.0.0",
    type: DeployType.HELM,
    name: "Sample App",
    manifest: {
      type: "helm",
      id: "sample-app",
      name: "Sample App",
      variables: {
        replicas: { default: 1, overridable: true },
        "image.tag": { default: "alpine", overridable: false },
      },
    },
    chartRef: "oci://harbor.example.com/charts/sample-app",
    chartVersion: "1.0.0",
    values: { replicas: 1, image: { repository: "nginx", tag: "alpine" } },
    compose: null,
    profiles: {
      uat: { values: { replicas: 2 }, env: {} },
      prod: {
        release: "sample",
        namespace: "production",
        values: {},
        env: {},
      },
    },
    createdAt: new Date(),
    ...overrides,
  } as Release;
}

describe("buildDeployTarget", () => {
  it("names the target after app and profile and merges profile values", () => {
    expect(buildDeployTarget(release(), "uat")).toEqual({
      type: "helm",
      release: "sample-app-uat",
      namespace: "sample-app-uat",
      chart: {
        ref: "oci://harbor.example.com/charts/sample-app",
        version: "1.0.0",
      },
      values: { replicas: 2, image: { repository: "nginx", tag: "alpine" } },
    });
  });

  it("lets the profile name the release and namespace", () => {
    expect(buildDeployTarget(release(), "prod")).toMatchObject({
      release: "sample",
      namespace: "production",
    });
  });

  it("applies variable overrides on top of profile values", () => {
    const target = buildDeployTarget(release(), "uat", { replicas: 5 });
    expect(target).toMatchObject({ values: { replicas: 5 } });
  });

  it("refuses releases left over from the compose type", () => {
    expect(() =>
      buildDeployTarget(
        release({
          type: DeployType.COMPOSE,
          chartRef: null,
          chartVersion: null,
        }),
        "uat"
      )
    ).toThrow(ReleaseInvalidError);
  });

  it("leaves secrets out when the release declares none", () => {
    expect(buildDeployTarget(release(), "uat")).not.toHaveProperty("secrets");
  });

  it("tells the agent which secrets the release needs", () => {
    const base = release();
    const declared = release({
      manifest: { ...(base.manifest as object), secrets: ["TOKEN"] },
    });
    expect(buildDeployTarget(declared, "uat").secrets).toEqual({
      appId: "sample-app",
      names: ["TOKEN"],
    });
  });

  it("points an aliased profile at the secrets of the profile it was copied from", () => {
    const base = release();
    const declared = release({
      manifest: { ...(base.manifest as object), secrets: ["TOKEN"] },
      profiles: {
        ...(base.profiles as object),
        "pr-1": { aliasOf: "prod", values: {}, env: {} },
        same: {
          aliasOf: "prod",
          release: "sample",
          namespace: "production",
          values: {},
          env: {},
        },
      },
    });
    expect(buildDeployTarget(declared, "pr-1").secrets).toEqual({
      appId: "sample-app",
      names: ["TOKEN"],
      copyFrom: { type: "helm", release: "sample", namespace: "production" },
    });
    // 和来源是同一个目标时没有可复制的
    expect(buildDeployTarget(declared, "same").secrets).not.toHaveProperty(
      "copyFrom"
    );
  });

  it("rejects profiles the release does not have", () => {
    expect(() => buildDeployTarget(release(), "nope")).toThrow(
      ProfileNotFoundError
    );
  });
});

describe("variable overrides", () => {
  it("only keeps overrides the current release still allows", () => {
    expect(
      applicableOverrides(release(), {
        replicas: 3,
        "image.tag": "evil",
        removed: "x",
      })
    ).toEqual({ replicas: 3 });
  });

  it("writes nested value paths", () => {
    const values: Record<string, unknown> = { web: { replicas: 1 } };
    setValuePath(values, "web.image.tag", "v2");
    expect(values).toEqual({ web: { replicas: 1, image: { tag: "v2" } } });
  });
});

describe("checkMqttAcl", () => {
  const agent = "agent:k8s-uat";

  it("lets an agent subscribe only to its own commands", () => {
    const subscribe = (topic: string) =>
      checkMqttAcl({ username: agent, topic, action: "subscribe" });
    expect(subscribe("cyclops/env/k8s-uat/cmd")).toBe(true);
    expect(subscribe("cyclops/env/k8s-prod/cmd")).toBe(false);
    expect(subscribe("cyclops/env/+/cmd")).toBe(false);
    expect(subscribe("cyclops/env/k8s-uat/#")).toBe(false);
    expect(subscribe("#")).toBe(false);
  });

  it("lets an agent publish only its own reports", () => {
    const publish = (topic: string) =>
      checkMqttAcl({ username: agent, topic, action: "publish" });
    expect(publish("cyclops/env/k8s-uat/presence")).toBe(true);
    expect(publish("cyclops/env/k8s-uat/state/helm.ns.rel")).toBe(true);
    expect(publish("cyclops/env/k8s-uat/log/req_1")).toBe(true);
    expect(publish("cyclops/env/k8s-uat/result/req_1")).toBe(true);
    // 指令只能由 cyclops 下发
    expect(publish("cyclops/env/k8s-uat/cmd")).toBe(false);
    expect(publish("cyclops/env/k8s-prod/state/helm.ns.rel")).toBe(false);
    expect(publish("cyclops/env/k8s-uat/result/a/b")).toBe(false);
  });

  it("denies anything that is not an agent account", () => {
    expect(
      checkMqttAcl({
        username: "someone",
        topic: "cyclops/env/k8s-uat/cmd",
        action: "subscribe",
      })
    ).toBe(false);
    expect(checkMqttAcl({})).toBe(false);
  });
});

describe("assertScope", () => {
  it("lets the admin scope do anything", () => {
    expect(() => assertScope({ kind: "admin" })).not.toThrow();
    expect(() => assertScope({ kind: "admin" }, "any-app")).not.toThrow();
  });

  it("limits an app token to its own app", () => {
    const scope: DeployScope = {
      kind: "app",
      appId: "sample-app",
      clusters: ["uat"],
    };
    expect(() => assertScope(scope, "sample-app")).not.toThrow();
    expect(() => assertScope(scope, "other-app")).toThrow(DeployForbiddenError);
    // 不带 appId 的操作（登记集群、签发 token）只有 admin 能做
    expect(() => assertScope(scope)).toThrow(DeployForbiddenError);
  });

  it("limits an app token to the clusters it was issued for", () => {
    const scope: DeployScope = {
      kind: "app",
      appId: "sample-app",
      clusters: ["uat"],
    };
    expect(() => assertScope(scope, "sample-app", "uat")).not.toThrow();
    expect(() => assertScope(scope, "sample-app", "prod")).toThrow(
      DeployForbiddenError
    );
    // 发布版本不针对集群
    expect(() => assertScope(scope, "sample-app")).not.toThrow();
    // ADR-0003 之前签发的 token 没有集群列表，哪个集群都不能部署
    const legacy: DeployScope = {
      kind: "app",
      appId: "sample-app",
      clusters: [],
    };
    expect(() => assertScope(legacy, "sample-app", "uat")).toThrow(
      DeployForbiddenError
    );
  });
});
