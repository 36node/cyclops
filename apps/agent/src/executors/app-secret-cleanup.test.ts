import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ run: vi.fn(), runOrThrow: vi.fn() }));
vi.mock("../exec", () => mocks);

import { createSecretStore } from "./secrets";

const target = { type: "helm" as const, namespace: "preview", release: "pr-2" };
const secret = {
  metadata: {
    name: "pr-2-cyclops-secrets",
    uid: "uid-1",
    labels: {
      "cyclops.36node.com/managed": "true",
      "cyclops.36node.com/app": "app-one",
    },
  },
  data: { PASSWORD: "fixture" },
};
const store = createSecretStore({
  kubectlContext: [],
  checksumKey: "test-key",
});
beforeEach(() => {
  vi.clearAllMocks();
  mocks.run.mockResolvedValue({
    code: 0,
    stdout: JSON.stringify(secret),
    stderr: "",
  });
  mocks.runOrThrow.mockResolvedValue({ code: 0, stdout: "", stderr: "" });
});
it("清理应用 Secret 使用 UID 前置条件并等待删除完成", async () => {
  await store.cleanup(target, "app-one", vi.fn());
  expect(mocks.runOrThrow).toHaveBeenCalledWith(
    "kubectl",
    [
      "delete",
      "--raw",
      "/api/v1/namespaces/preview/secrets/pr-2-cyclops-secrets",
      "-f",
      "-",
    ],
    {
      input: JSON.stringify({
        apiVersion: "v1",
        kind: "DeleteOptions",
        preconditions: { uid: "uid-1" },
      }),
    }
  );
  expect(mocks.runOrThrow).toHaveBeenCalledWith(
    "kubectl",
    expect.arrayContaining([
      "wait",
      "--for=delete",
      "secret/pr-2-cyclops-secrets",
    ])
  );
});
it("同名但属于其他应用的 Secret 不删除", async () => {
  await expect(store.cleanup(target, "app-two", vi.fn())).rejects.toThrow();
  expect(mocks.runOrThrow).not.toHaveBeenCalled();
});
it("已不存在的 Secret 重试成功", async () => {
  mocks.run.mockResolvedValue({ code: 1, stderr: "NotFound", stdout: "" });
  await expect(
    store.cleanup(target, "app-one", vi.fn())
  ).resolves.toBeUndefined();
  expect(mocks.runOrThrow).not.toHaveBeenCalled();
});
