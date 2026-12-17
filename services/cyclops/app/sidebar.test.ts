import { afterEach, describe, expect, it, vi } from "vitest";

import type { Workload } from "../../deploy";
import { listAlertInstances } from "../alert";
import { getAppSidebarStatuses } from "./sidebar";

const app = {
  id: "app_abc123",
  environmentId: "k8s-store",
  namespace: "web",
  release: "shop",
  status: "running",
  live: null,
  deleting: false,
  deletionError: null,
} as const;

const alert = {
  cluster: app.environmentId,
  namespace: app.namespace,
  workload: "shop-api-748fb-qr2",
  status: "ALERTING",
} as const;

function pod(status: string, startedAt?: string) {
  return {
    name: "shop-task-123",
    ready: false,
    status,
    restarts: 1,
    startedAt,
  };
}

function withPods(kind: string, instances: Workload["instances"]) {
  return {
    ...app,
    live: {
      installed: true,
      workloads: [{ name: "shop-task", ready: 1, desired: 1, kind, instances }],
    },
  };
}

describe("getAppSidebarStatuses", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("只显示所属集群、命名空间和 release 的告警", () => {
    const apps = [
      app,
      { ...app, id: "other", environmentId: "k8s-other" },
      { ...app, id: "other-ns", namespace: "staging" },
      { ...app, id: "prefix", release: "sho" },
    ];
    expect([...getAppSidebarStatuses(apps, [alert])]).toEqual([
      [app.id, "alerting"],
      ["other", "running"],
      ["other-ns", "running"],
      ["prefix", "running"],
    ]);
  });

  it("release 名互为前缀时只标记最长匹配，已触发的告警优先于判定中", () => {
    const apps = [app, { ...app, id: "api", release: "shop-api" }];
    const pending = { ...alert, status: "PENDING" } as const;
    expect([...getAppSidebarStatuses(apps, [alert, pending])]).toEqual([
      [app.id, "running"],
      ["api", "alerting"],
    ]);
    expect(getAppSidebarStatuses(apps, [pending]).get("api")).toBe(
      "pending-alert"
    );
  });

  it("实际 Pod 归属优先于同名的其他 release，忽略被禁用的实例", () => {
    const actual = withPods("Deployment", [pod("Running")]);
    const apps = [actual, { ...app, id: "task", release: "shop-task" }];
    const own = { ...alert, workload: "shop-task-123" };
    expect([...getAppSidebarStatuses(apps, [own])]).toEqual([
      [app.id, "alerting"],
      ["task", "running"],
    ]);
    expect(
      getAppSidebarStatuses(apps, [{ ...own, severity: "none" }]).get(app.id)
    ).toBe("running");
  });

  it("缺少 cluster 的告警只归管理集群，工作负载名可等于 release", () => {
    const local = { ...alert, cluster: null, workload: "shop" };
    expect(getAppSidebarStatuses([app], [local], "elsewhere").get(app.id)).toBe(
      "running"
    );
    expect(
      getAppSidebarStatuses([app], [local], app.environmentId).get(app.id)
    ).toBe("alerting");
  });

  it("只读取一次 Prometheus，排除节点和 severity=none 的规则", async () => {
    const name = { cluster: app.environmentId, namespace: app.namespace };
    const fetchRules = vi.fn(() =>
      Promise.resolve(
        Response.json({
          status: "success",
          data: {
            groups: [
              {
                name: "app",
                rules: [
                  {
                    type: "alerting",
                    name: "Health",
                    alerts: [
                      {
                        state: "firing",
                        labels: { ...name, node: "shop-node" },
                      },
                      { state: "firing", labels: { ...name, pod: "api-v2" } },
                      {
                        state: "pending",
                        labels: { ...name, deployment: "web" },
                      },
                    ],
                  },
                  {
                    type: "alerting",
                    name: "Ignore",
                    labels: { severity: "none" },
                    alerts: [
                      { state: "firing", labels: { ...name, pod: "shop-api" } },
                    ],
                  },
                ],
              },
            ],
          },
        })
      )
    );
    vi.stubGlobal("fetch", fetchRules);
    const apps = [
      app,
      { ...app, id: "api", release: "api" },
      { ...app, id: "web", release: "web" },
    ];
    const alerts = await listAlertInstances();
    expect([...getAppSidebarStatuses(apps, alerts)]).toEqual([
      [app.id, "running"],
      ["api", "alerting"],
      ["web", "pending-alert"],
    ]);
    expect(fetchRules).toHaveBeenCalledTimes(1);
  });

  it.each([
    "Failed",
    "CrashLoopBackOff",
    "ImagePullBackOff",
    "OOMKilled",
  ])("副本已就绪仍有 %s Pod 时，错误优先于告警", (status) => {
    const liveApp = withPods("Deployment", [pod(status)]);
    expect(getAppSidebarStatuses([liveApp], [alert]).get(app.id)).toBe(
      "pod-error"
    );
  });

  it("定时任务按最新一次执行判断，历史失败不会一直标红", () => {
    const failed = pod("Failed", "2026-12-01T00:00:00Z");
    const succeeded = pod("Completed", "2026-12-02T00:00:00Z");
    const liveApp = withPods("CronJob", [failed, succeeded]);
    expect(getAppSidebarStatuses([liveApp], []).get(app.id)).toBe("running");
    const broken = withPods("CronJob", [failed]);
    expect(getAppSidebarStatuses([broken], []).get(app.id)).toBe("pod-error");
  });

  it("监控查询失败不能显示正常，部署错误始终优先", () => {
    const failure = { ...app, id: "failure", status: "failed" } as const;
    const unready = { ...app, id: "unready", status: "not-ready" } as const;
    expect([...getAppSidebarStatuses([app, failure, unready], null)]).toEqual([
      [app.id, "alerts-unavailable"],
      ["failure", "failed"],
      ["unready", "not-ready"],
    ]);
    expect(getAppSidebarStatuses([failure], [alert]).get(failure.id)).toBe(
      "failed"
    );
    expect(getAppSidebarStatuses([unready], [alert]).get(unready.id)).toBe(
      "not-ready"
    );
  });

  it("没有告警时保留部署状态，忽略已解除的告警", () => {
    const status = [
      "not-deployed",
      "deploying",
      "unknown",
      "uninstalled",
      "running",
    ] as const;
    const apps = status.map((state) => ({ ...app, id: state, status: state }));
    expect([
      ...getAppSidebarStatuses(apps, [{ ...alert, status: "NORMAL" }]).values(),
    ]).toEqual(status);
  });
});
