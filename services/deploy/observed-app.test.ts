import { expect, it, vi } from "vitest";

vi.mock("@repo/db", () => ({ db: {} }));
vi.mock("./environment", () => ({ isEnvironmentOnline: vi.fn() }));

import { observedStatus } from "./observed-app";

it("没有本地部署历史的外部应用仍以真实工作负载判断运行状态", () => {
  expect(
    observedStatus(
      {
        installed: true,
        chartVersion: "1.2.3",
        workloads: [
          {
            kind: "Deployment",
            name: "web",
            ready: 1,
            desired: 1,
            instances: [],
          },
        ],
      },
      true
    ).status
  ).toBe("running");
  expect(observedStatus({ installed: false, workloads: [] }, true).status).toBe(
    "uninstalled"
  );
  expect(observedStatus(null, true).status).toBe("unknown");
  expect(observedStatus(null, false).note).toContain("离线");
});
