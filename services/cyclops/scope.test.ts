import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getClusterCpuSummary } from "./glance/cluster-cpu";
import { getClusterMemorySummary } from "./glance/cluster-memory";
import { getContainerSummary } from "./glance/container-summary";
import { getNodeSummary } from "./glance/node-summary";
import { listNodeMetrics } from "./node";
import {
  getClusterOverview,
  monitoringCluster,
  resolveMonitoringView,
} from "./scope";

const registered = [
  { id: "k8s-mgmt", online: true },
  { id: "k8s-prod", online: false },
];

describe("monitoringCluster", () => {
  it("includes unlabelled alerts even if only the management cluster is registered", () => {
    expect(monitoringCluster(registered[0], "k8s-mgmt")).toEqual({
      ...registered[0],
      local: true,
    });
    expect(monitoringCluster(registered[1], "k8s-mgmt")).toEqual({
      ...registered[1],
      local: false,
    });
  });
});

describe("resolveMonitoringView", () => {
  it("keeps queries unscoped when no management cluster id is configured", () => {
    expect(resolveMonitoringView(registered, "k8s-prod", undefined)).toEqual({
      mode: "single",
    });
  });

  it("keeps queries unscoped when there is only one cluster", () => {
    expect(
      resolveMonitoringView([registered[0]], "k8s-mgmt", "k8s-mgmt")
    ).toEqual({ mode: "single" });
    expect(resolveMonitoringView([], undefined, "k8s-mgmt")).toEqual({
      mode: "single",
    });
  });

  it("lists the management cluster first and marks it local", () => {
    expect(resolveMonitoringView(registered, undefined, "k8s-mgmt")).toEqual({
      mode: "all",
      clusters: [
        { id: "k8s-mgmt", local: true, online: true },
        { id: "k8s-prod", local: false, online: false },
      ],
    });
  });

  it("leaves out the Prometheus host cluster when it is not registered", () => {
    const view = resolveMonitoringView(registered, undefined, "mgmt");
    expect(view).toEqual({
      mode: "all",
      clusters: [
        { id: "k8s-mgmt", local: false, online: true },
        { id: "k8s-prod", local: false, online: false },
      ],
    });
    expect(resolveMonitoringView(registered, "mgmt", "mgmt").mode).toBe("all");
  });

  it("still scopes queries to the only registered cluster when the host cluster is not registered", () => {
    // 不限定的话，Prometheus 所在集群自己的数据（没有 cluster 标签）会混进来
    const cluster = { id: "k8s-prod", local: false, online: false };
    expect(resolveMonitoringView([registered[1]], undefined, "mgmt")).toEqual({
      mode: "cluster",
      cluster,
      clusters: [cluster],
    });
  });

  it("only accepts a selection that is a known cluster", () => {
    expect(
      resolveMonitoringView(registered, "k8s-prod", "k8s-mgmt")
    ).toMatchObject({ mode: "cluster", cluster: { id: "k8s-prod" } });
    expect(
      resolveMonitoringView(registered, 'x"} or up{a="', "k8s-mgmt").mode
    ).toBe("all");
  });
});

describe("every monitoring query takes the cluster condition", () => {
  const cluster = { id: "k8s-prod", local: false, online: true };
  const queries: string[] = [];

  beforeEach(() => {
    queries.length = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: URL | string) => {
        const url = new URL(input.toString());
        const query = url.searchParams.get("query");
        if (query) {
          queries.push(query);
        }
        const data = url.pathname.endsWith("/rules")
          ? { groups: [] }
          : {
              resultType: url.pathname.endsWith("query_range")
                ? "matrix"
                : "vector",
              result: [],
            };
        return Promise.resolve(Response.json({ status: "success", data }));
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("scopes each selector of each query the pages run", async () => {
    await Promise.all([
      getClusterCpuSummary(cluster),
      getClusterMemorySummary(cluster),
      getContainerSummary(cluster),
      getNodeSummary(cluster),
      listNodeMetrics("cpu", "24h", cluster),
      listNodeMetrics("memory", "24h", cluster),
      getClusterOverview(cluster),
    ]);

    expect(queries.length).toBeGreaterThan(20);
    for (const query of queries) {
      // 选择器的个数 = 指标名的个数；每个都要带上条件
      const selectors = query.match(/\b(node|kube)_[a-z_]+/gi) ?? [];
      const scoped = query.match(/cluster="k8s-prod"/g) ?? [];
      expect(scoped.length, query).toBe(selectors.length);
      expect(selectors.length, query).toBeGreaterThan(0);
    }
  });

  it("sends the queries unchanged without a cluster", async () => {
    await Promise.all([getClusterCpuSummary(), getNodeSummary()]);
    expect(queries.length).toBeGreaterThan(5);
    for (const query of queries) {
      expect(query).not.toContain("cluster");
    }
  });
});
