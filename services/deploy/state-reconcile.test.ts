import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  deployments: vi.fn(),
  apps: vi.fn(),
  states: vi.fn(),
  request: vi.fn(),
  record: vi.fn(),
}));
vi.mock("@repo/db", () => ({
  db: {
    app: { findMany: mocks.apps },
    deployment: { findMany: mocks.deployments },
    targetState: { findMany: mocks.states },
  },
  DeploymentStatus: { PENDING: "PENDING" },
}));
vi.mock("./deployment", () => ({ recordTargetState: mocks.record }));
vi.mock("./request", () => ({ requestAgent: mocks.request }));

import { reconcileMissingStates } from "./state-reconcile";

const target = { type: "helm", namespace: "example", release: "web" };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.apps.mockResolvedValue([]);
  mocks.deployments.mockResolvedValue([{ target, status: "SUCCEEDED" }]);
  mocks.states.mockResolvedValue([]);
  mocks.request.mockResolvedValue({
    snapshot: { installed: false, workloads: [] },
  });
  mocks.record.mockResolvedValue(undefined);
});
it("agent 重启后补查缺失目标，并记录未安装快照", async () => {
  await reconcileMissingStates("cluster");
  expect(mocks.request).toHaveBeenCalledWith("cluster", {
    action: "status",
    target,
  });
  expect(mocks.record).toHaveBeenCalledWith(
    expect.objectContaining({
      envId: "cluster",
      target,
      snapshot: { installed: false, workloads: [] },
    })
  );
});
it("外部管理应用没有部署记录也查询真实状态", async () => {
  mocks.deployments.mockResolvedValue([]);
  mocks.apps.mockResolvedValue([
    { namespace: "cyclops-uat", release: "cyclops-uat" },
  ]);
  await reconcileMissingStates("cluster");
  expect(mocks.request).toHaveBeenCalledWith("cluster", {
    action: "status",
    target: { type: "helm", namespace: "cyclops-uat", release: "cyclops-uat" },
  });
});
it("已有新鲜推送状态时不发查询", async () => {
  mocks.states.mockResolvedValue([
    { key: "helm.example.web", reportedAt: new Date() },
  ]);
  await reconcileMissingStates("cluster");
  expect(mocks.request).not.toHaveBeenCalled();
});
it("部署期间不补查；读取失败不伪造未安装状态", async () => {
  mocks.deployments.mockResolvedValue([{ target, status: "PENDING" }]);
  await reconcileMissingStates("cluster");
  expect(mocks.request).not.toHaveBeenCalled();
  mocks.deployments.mockResolvedValue([{ target, status: "SUCCEEDED" }]);
  mocks.request.mockRejectedValue(new Error("offline"));
  await reconcileMissingStates("cluster");
  expect(mocks.record).not.toHaveBeenCalled();
});
it("同一集群的重叠心跳只触发一轮查询", async () => {
  await Promise.all([
    reconcileMissingStates("cluster"),
    reconcileMissingStates("cluster"),
  ]);
  expect(mocks.request).toHaveBeenCalledTimes(1);
});
