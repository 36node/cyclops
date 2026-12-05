import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { alertObject, listAlertInstances } from "./instances";

const groups = [
  {
    name: "node",
    rules: [
      {
        type: "alerting",
        name: "NodeDiskUsageHigh",
        state: "firing",
        labels: { severity: "warning" },
        alerts: [
          {
            state: "firing",
            activeAt: "2026-12-04T07:52:00Z",
            labels: {
              alertname: "NodeDiskUsageHigh",
              cluster: "k8s-prod",
              instance: "10.0.0.7:9100",
              node: "node-07",
            },
          },
          {
            state: "pending",
            activeAt: "2026-12-04T09:18:00Z",
            labels: { alertname: "NodeDiskUsageHigh", instance: "mgmt-01" },
          },
        ],
      },
      {
        type: "alerting",
        name: "ContainerMemoryHigh",
        state: "pending",
        labels: { severity: "warning" },
        alerts: [
          {
            state: "pending",
            activeAt: "2026-12-04T09:24:00Z",
            labels: {
              alertname: "ContainerMemoryHigh",
              cluster: "k8s-prod",
              namespace: "u-admin",
              pod: "web-6c9f7d-8mzlt",
            },
          },
        ],
      },
      {
        type: "alerting",
        name: "Watchdog",
        state: "firing",
        labels: { severity: "none" },
        alerts: [{ state: "firing", labels: { alertname: "Watchdog" } }],
      },
    ],
  },
];

describe("alertObject", () => {
  it("prefers the most specific label", () => {
    expect(alertObject({ pod: "web-1", node: "node-1" })).toBe("web-1");
    expect(alertObject({ node: "node-1", instance: "10.0.0.1:9100" })).toBe(
      "node-1"
    );
    expect(alertObject({ instance: "10.0.0.1:9100" })).toBe("10.0.0.1:9100");
  });

  it("returns null when no label names an object", () => {
    expect(alertObject({ alertname: "X", severity: "warning" })).toBeNull();
  });
});

describe("listAlertInstances", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(Response.json({ status: "success", data: { groups } }))
      )
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("matches every instance with its own labels", async () => {
    const instances = await listAlertInstances();
    expect(
      instances.map(({ name, status, object, namespace, cluster }) => ({
        name,
        status,
        object,
        namespace,
        cluster,
      }))
    ).toEqual([
      {
        name: "NodeDiskUsageHigh",
        status: "ALERTING",
        object: "node-07",
        namespace: null,
        cluster: "k8s-prod",
      },
      {
        name: "ContainerMemoryHigh",
        status: "PENDING",
        object: "web-6c9f7d-8mzlt",
        namespace: "u-admin",
        cluster: "k8s-prod",
      },
      {
        name: "NodeDiskUsageHigh",
        status: "PENDING",
        object: "mgmt-01",
        namespace: null,
        cluster: null,
      },
    ]);
  });

  it("only lists the instances of the given cluster", async () => {
    const remote = await listAlertInstances({ id: "k8s-prod", local: false });
    expect(remote.map((item) => item.object)).toEqual([
      "node-07",
      "web-6c9f7d-8mzlt",
    ]);
    const local = await listAlertInstances({ id: "k8s-mgmt", local: true });
    expect(local.map((item) => item.object)).toEqual(["mgmt-01"]);
  });
});
