import { DeployType, type Release } from "@repo/db";
import { describe, expect, it } from "vitest";

import { checkMqttAcl, resolveDeployScope } from "./access";
import { buildDeployTarget } from "./deployment";
import { ReleaseInvalidError } from "./errors";

const app = { key: "app-abc123", release: "web", namespace: "team" };

function release(overrides: Partial<Release> = {}): Release {
  return {
    id: "rel_1",
    appId: app.key,
    version: "r1",
    type: DeployType.HELM,
    name: "web",
    manifest: { secrets: [] },
    chartRef: "oci://harbor.example.com/charts/web",
    chartVersion: "1.0.0",
    values: { replicas: 1, image: { tag: "alpine" } },
    compose: null,
    profiles: {},
    createdAt: new Date(),
    ...overrides,
  };
}

describe("buildDeployTarget", () => {
  it("用已登记的应用定位，忽略旧 profile 的目标、变量和 Secret 来源", () => {
    const revision = release({
      profiles: {
        default: {
          namespace: "foreign",
          release: "other",
          values: { replicas: 5 },
          aliasOf: "prod",
        },
        prod: { namespace: "prod", release: "other" },
      },
      manifest: { secrets: ["TOKEN"] },
    });
    expect(buildDeployTarget(app, revision)).toEqual({
      type: "helm",
      appId: app.key,
      release: app.release,
      namespace: app.namespace,
      chart: {
        ref: revision.chartRef,
        version: revision.chartVersion,
      },
      values: revision.values,
      policy: { namespacedOnly: true, namePrefix: false },
      secrets: { appId: app.key, names: ["TOKEN"] },
    });
  });

  it("没有 Secret 时不要求 agent 提供公钥", () => {
    expect(buildDeployTarget(app, release())).not.toHaveProperty("secrets");
  });

  it.each([
    { appId: "legacy" },
    { type: DeployType.COMPOSE },
    { chartRef: null },
    { chartVersion: null },
  ])("拒绝其他应用或不完整的版本 %j", (fields) => {
    expect(() => buildDeployTarget(app, release(fields))).toThrow(
      ReleaseInvalidError
    );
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

describe("resolveDeployScope", () => {
  it("recognizes the configured global token", async () => {
    const globalToken = "test-global-token";
    await expect(resolveDeployScope(globalToken, globalToken)).resolves.toEqual(
      {
        kind: "admin",
      }
    );
  });

  it("rejects the retired application token format", async () => {
    await expect(
      resolveDeployScope("cyt_sample-app_test-fixture", "test-global-token")
    ).resolves.toBeNull();
  });
});
