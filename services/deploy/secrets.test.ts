import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  app: vi.fn(),
  environment: vi.fn(),
  names: vi.fn(),
  request: vi.fn(),
}));

vi.mock("@repo/db", () => ({
  db: {
    app: { findUnique: mocks.app },
    targetSecret: { findMany: mocks.names },
  },
}));
vi.mock("./app-cleanup", () => ({ assertAppNotDeleting: vi.fn() }));
vi.mock("./audit", () => ({ audit: vi.fn() }));
vi.mock("./environment", () => ({
  getEnvironmentOrThrow: mocks.environment,
  isEnvironmentOnline: () => false,
}));
vi.mock("./request", () => ({ requestAgent: mocks.request }));

import { AppNotFoundError, EnvironmentOfflineError } from "./errors";
import { getTargetSecretContext, getTargetSecrets } from "./secrets";

const ref = { appId: "app-abc123", environmentId: "k8s", profile: "default" };
const target = { type: "helm", namespace: "team", release: "web" };

describe("应用 Secret 目标", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.app.mockResolvedValue({
      ...target,
      key: ref.appId,
      environmentId: "k8s",
    });
    mocks.environment.mockResolvedValue({ id: "k8s", publicKey: "test-key" });
  });

  it("首次部署前直接根据应用登记取公钥与目标，无需占位版本或请求 agent", async () => {
    await expect(getTargetSecretContext(ref)).resolves.toEqual({
      target,
      publicKey: "test-key",
    });
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it("已吊销凭证的集群不再提供录入上下文", async () => {
    mocks.environment.mockResolvedValue({ revokedAt: new Date() });
    await expect(getTargetSecretContext(ref)).rejects.toThrow(
      EnvironmentOfflineError
    );
  });

  it("没有应用登记时不再从历史版本推断目标", async () => {
    mocks.app.mockResolvedValue(null);
    await expect(getTargetSecrets(ref)).rejects.toThrow(AppNotFoundError);
    expect(mocks.environment).not.toHaveBeenCalled();
  });

  it("离线时保留本应用的 Secret 登记，状态未知", async () => {
    mocks.names.mockResolvedValue([
      { name: "DB_HOST", updatedAt: new Date(0), updatedBy: "alice" },
    ]);
    const view = await getTargetSecrets(ref);
    expect(mocks.names).toHaveBeenCalledWith({ where: ref });
    expect(view.entries).toEqual([
      {
        name: "DB_HOST",
        set: null,
        updatedAt: new Date(0).toISOString(),
        updatedBy: "alice",
      },
    ]);
    expect(mocks.request).not.toHaveBeenCalled();
  });
});
