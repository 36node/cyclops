import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ run: vi.fn(), runOrThrow: vi.fn() }));
vi.mock("../exec", () => mocks);
vi.mock("./secrets", () => ({
  createSecretStore: () => ({ names: async () => [] }),
}));

import { createHelmExecutor } from "./helm";

const executor = createHelmExecutor({
  agentId: "uat",
  plainHttp: false,
  secretChecksumKey: "test",
});
const target = {
  type: "helm" as const,
  namespace: "cyclops-uat",
  release: "cyclops-uat",
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.run.mockResolvedValue({
    code: 0,
    stdout: JSON.stringify({
      revision: 10,
      chart: "cyclops-chart",
      version: "0.7.0-sha-example",
    }),
    stderr: "",
  });
  mocks.runOrThrow.mockResolvedValue({ code: 0, stdout: "", stderr: "" });
});
it("uses Helm metadata's chart version and numeric revision", async () => {
  expect(await executor.status(target)).toMatchObject({
    installed: true,
    revision: 10,
    chartVersion: "0.7.0-sha-example",
  });
  expect(mocks.run).toHaveBeenCalledWith("helm", [
    "get",
    "metadata",
    "cyclops-uat",
    "-n",
    "cyclops-uat",
    "-o",
    "json",
  ]);
});
it("missing release is uninstalled while query failure is not fabricated", async () => {
  mocks.run.mockResolvedValue({
    code: 1,
    stdout: "",
    stderr: "release: not found",
  });
  expect(await executor.status(target)).toMatchObject({ installed: false });
  mocks.run.mockResolvedValue({
    code: 1,
    stdout: "",
    stderr: "permission denied",
  });
  await expect(executor.status(target)).rejects.toThrow("permission denied");
});
