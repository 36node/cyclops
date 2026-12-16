import { describe, expect, it } from "vitest";

import { clusterHealth } from "./cluster-health";

const online = { online: true, revoked: false };
const clusters = [
  { id: "management", ...online },
  { id: "dev", ...online },
  { id: "prod", ...online },
  { id: "idle", ...online, online: false },
  { id: "old", revoked: true, online: false },
];
const warning = { status: "ALERTING", severity: "warning" } as const;
const critical = { status: "ALERTING", severity: "critical" } as const;

describe("clusterHealth", () => {
  it("shows the worst status per cluster and ignores old alerts for disconnected agents", () => {
    const health = clusterHealth(
      clusters,
      [
        { ...warning, cluster: "dev" },
        { ...warning, cluster: "prod" },
        { ...critical, cluster: "prod" },
        { ...warning, cluster: "prod" },
        { ...critical, cluster: "idle" },
        { ...critical, cluster: "old" },
      ],
      "management"
    );
    expect(Object.fromEntries(health)).toEqual({
      management: "healthy",
      dev: "warning",
      prod: "critical",
      idle: "offline",
      old: "revoked",
    });
  });

  it("only assigns unlabeled alerts to the registered management cluster", () => {
    const alerts = [
      { ...critical, cluster: null },
      { ...critical, cluster: "not-registered" },
    ];
    const health = clusterHealth(clusters, alerts, "management");
    expect(health.get("management")).toBe("critical");
    expect(health.get("dev")).toBe("healthy");
    expect(health.has("not-registered")).toBe(false);
    expect(clusterHealth(clusters, alerts, "outside")).toEqual(
      clusterHealth(clusters, [])
    );
  });

  it("does not report recovery or disabled alerts, and distinguishes pending from firing", () => {
    const health = clusterHealth(clusters, [
      { ...critical, status: "NORMAL", cluster: "management" },
      { ...warning, severity: "none", cluster: "management" },
      { ...critical, status: "PENDING", cluster: "dev" },
      { status: "ALERTING", cluster: "prod" },
      { ...critical, status: "PENDING", cluster: "prod" },
    ]);
    expect(health.get("management")).toBe("healthy");
    expect(health.get("dev")).toBe("pending");
    expect(health.get("prod")).toBe("warning");
  });

  it("does not mark agents healthy when the alert query failed", () => {
    const health = clusterHealth(clusters, null);
    expect(health.get("dev")).toBe("unknown");
    expect(health.get("idle")).toBe("offline");
    expect(health.get("old")).toBe("revoked");
    expect(clusterHealth([], null).size).toBe(0);
  });
});
