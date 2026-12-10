import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  online: true,
  allowed: true,
  reply: (): Promise<{ output?: string }> => Promise.resolve({ output: "[]" }),
  sent: [] as { environmentId: string; command: Record<string, unknown> }[],
}));

vi.mock("@repo/db", () => ({
  db: {},
  DeploymentAction: { DEPLOY: "DEPLOY", UNINSTALL: "UNINSTALL" },
  DeploymentStatus: {
    PENDING: "PENDING",
    SUCCEEDED: "SUCCEEDED",
    FAILED: "FAILED",
    TIMEOUT: "TIMEOUT",
  },
  DeployType: { HELM: "HELM" },
}));
vi.mock("./account-registry", () => ({ syncNamespaceRegistry: vi.fn() }));
vi.mock("./deployment", () => ({}));
vi.mock("./audit", () => ({ audit: vi.fn() }));
vi.mock("./environment", () => ({
  getEnvironmentOrThrow: (id: string) => Promise.resolve({ id }),
  isEnvironmentOnline: () => state.online,
}));
vi.mock("./namespace", () => ({
  assertNamespaceAccess: () =>
    state.allowed ? Promise.resolve() : Promise.reject(new Error("forbidden")),
  personalNamespace: (account: string) => `u-${account}`,
}));
vi.mock("./request", () => ({
  requestAgent: (environmentId: string, command: Record<string, unknown>) => {
    state.sent.push({ environmentId, command });
    return state.reply();
  },
}));

import { listChartVersions } from "./app";
import type { Viewer } from "./namespace";

const viewer = { account: "me", admin: false } as unknown as Viewer;
const input = {
  environmentId: "k8s-a",
  namespace: "u-me",
  chartRef: "oci://registry.example.com/team/charts/app",
};

describe("listChartVersions", () => {
  beforeEach(() => {
    state.online = true;
    state.allowed = true;
    state.sent = [];
    state.reply = () => Promise.resolve({ output: '["1.2.0","1.1.0"]' });
  });

  it("问这个命名空间所在集群的 agent，不认仓库是哪家的", async () => {
    expect(await listChartVersions(viewer, input)).toEqual(["1.2.0", "1.1.0"]);
    expect(state.sent).toHaveLength(1);
    expect(state.sent[0]?.environmentId).toBe("k8s-a");
    expect(state.sent[0]?.command).toMatchObject({
      action: "chart.versions",
      target: { namespace: "u-me" },
      chart: { ref: input.chartRef },
    });
  });

  it("不能用的命名空间：拒绝，指令不会发出去", async () => {
    state.allowed = false;
    await expect(listChartVersions(viewer, input)).rejects.toThrow("forbidden");
    expect(state.sent).toHaveLength(0);
  });

  it("集群不在线、agent 没回应、回的不是版本号：都当作读不到", async () => {
    state.online = false;
    expect(await listChartVersions(viewer, input)).toEqual([]);
    expect(state.sent).toHaveLength(0);

    state.online = true;
    state.reply = () => Promise.reject(new Error("timeout"));
    expect(await listChartVersions(viewer, input)).toEqual([]);

    state.reply = () => Promise.resolve({ output: '["latest; rm -rf"]' });
    expect(await listChartVersions(viewer, input)).toEqual([]);
  });

  it("chart 地址不合规时不问 agent", async () => {
    expect(
      await listChartVersions(viewer, {
        ...input,
        chartRef: "oci://host-only/",
      })
    ).toEqual([]);
    expect(state.sent).toHaveLength(0);
  });
});
