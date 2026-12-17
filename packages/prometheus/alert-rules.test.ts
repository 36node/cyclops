import { beforeEach, describe, expect, it, vi } from "vitest";

import { listAlertRules, listAlerts, listAlertsWhere } from "./alert-rules";
import { promFetch } from "./client";

vi.mock("./client", () => ({ promFetch: vi.fn() }));

const alert = (state: "firing" | "pending", cluster?: string) => ({
  state,
  activeAt: "2026-12-01T00:00:00Z",
  labels: { alertname: "HighCpu", ...(cluster && { cluster }) },
  annotations: { description: "cpu" },
});

const mgmt = { id: "k8s-mgmt", local: true };
const prod = { id: "k8s-prod", local: false };
const idle = { id: "k8s-idle", local: false };

beforeEach(() => {
  vi.mocked(promFetch).mockResolvedValue({
    status: "success",
    data: {
      groups: [
        {
          name: "node",
          rules: [
            {
              name: "HighCpu",
              type: "alerting",
              state: "firing",
              labels: { severity: "warning" },
              annotations: { summary: "cpu high" },
              // 没有 cluster 标签的是管理集群自己的告警
              alerts: [alert("firing"), alert("pending", "k8s-prod")],
            },
          ],
        },
      ],
    },
  });
});

describe("alert rules by cluster", () => {
  it("reports the rule state across all clusters without a scope", async () => {
    const [rule] = await listAlertRules();
    expect(rule?.status).toBe("ALERTING");
  });

  it("derives the rule state from the alerts of the selected cluster", async () => {
    expect((await listAlertRules(mgmt))[0]?.status).toBe("ALERTING");
    expect((await listAlertRules(prod))[0]?.status).toBe("PENDING");
    expect((await listAlertRules(idle))[0]?.status).toBe("NORMAL");
  });

  it("treats alerts without a cluster label as the management cluster's", async () => {
    expect(await listAlerts("node", "HighCpu")).toHaveLength(2);
    expect(await listAlerts("node", "HighCpu", mgmt)).toHaveLength(1);
    expect(await listAlerts("node", "HighCpu", prod)).toHaveLength(1);
    expect(await listAlerts("node", "HighCpu", idle)).toHaveLength(0);
    expect((await listAlerts("node", "HighCpu", prod))[0]?.status).toBe(
      "PENDING"
    );
  });

  it("preserves instance severity, falling back to the rule without changing label matching", async () => {
    const instance = alert("firing", "k8s-prod");
    vi.mocked(promFetch).mockResolvedValue({
      status: "success",
      data: {
        groups: [
          {
            name: "node",
            rules: [
              {
                name: "HighCpu",
                type: "alerting",
                labels: { severity: "warning" },
                alerts: [
                  alert("firing"),
                  {
                    ...instance,
                    labels: { ...instance.labels, severity: "critical" },
                  },
                ],
              },
            ],
          },
        ],
      },
    });
    const signal = AbortSignal.timeout(1500);
    const result = await listAlertsWhere(() => true, undefined, signal);
    expect(promFetch).toHaveBeenLastCalledWith(
      "/api/v1/rules",
      undefined,
      signal
    );
    expect(result.map((item) => item.severity).sort()).toEqual([
      "critical",
      "warning",
    ]);
    expect(await listAlertsWhere((labels) => !labels.severity)).toMatchObject([
      { severity: "warning" },
    ]);
    expect(await listAlerts("node", "HighCpu", prod)).toMatchObject([
      { severity: "critical" },
    ]);
  });

  it("names the pod or workload an alert is about", async () => {
    const withLabels = (labels: Record<string, string>) => ({
      state: "firing" as const,
      activeAt: "2026-12-01T00:00:00Z",
      labels: { alertname: "HighCpu", ...labels },
    });
    vi.mocked(promFetch).mockResolvedValue({
      status: "success",
      data: {
        groups: [
          {
            name: "node",
            rules: [
              {
                name: "HighCpu",
                type: "alerting",
                state: "firing",
                alerts: [
                  withLabels({ pod: "web-1", deployment: "web" }),
                  withLabels({ deployment: "worker" }),
                  withLabels({ severity: "warning" }),
                ],
              },
            ],
          },
        ],
      },
    });
    const objects = (await listAlerts("node", "HighCpu")).map(
      (item) => item.object
    );
    expect(objects.sort()).toEqual(["web-1", "worker", undefined]);
  });
});
