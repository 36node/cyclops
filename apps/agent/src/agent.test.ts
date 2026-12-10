import {
  type Command,
  createTopics,
  PROTOCOL_VERSION,
  type Result,
} from "@repo/agent-protocol";
import { describe, expect, it, vi } from "vitest";

import { createCommandHandler } from "./agent";
import type { Executor } from "./executors/types";
import { createMemoryStore } from "./store";

const topics = createTopics();

const NOW = new Date("2026-11-25T10:00:00.000Z");

function setup(type: Executor["type"] = "helm") {
  const executor: Executor = {
    type,
    deploy: vi.fn((_target, log) => {
      log("deploying");
      log("deployed");
      return Promise.resolve();
    }),
    setSecrets: vi.fn(() => Promise.resolve()),
    deleteSecrets: vi.fn(() => Promise.resolve()),
    namespaceSecrets: vi.fn(() =>
      Promise.resolve({ shared: [], registry: [] })
    ),
    setSharedSecrets: vi.fn(() => Promise.resolve()),
    deleteSharedSecrets: vi.fn(() => Promise.resolve()),
    setRegistryCredential: vi.fn(() => Promise.resolve()),
    deleteRegistryCredential: vi.fn(() => Promise.resolve()),
    deleteNamespace: vi.fn(() => Promise.resolve()),
    uninstall: vi.fn(() => Promise.resolve()),
    list: vi.fn(() => Promise.resolve([])),
    logs: vi.fn((_target, _options, onLine) => {
      onLine("line 1");
      onLine("line 2");
      return Promise.resolve();
    }),
    describe: vi.fn(() => Promise.resolve("described")),
    chartValues: vi.fn(() => Promise.resolve("")),
    chartVersions: vi.fn(() => Promise.resolve(["1.2.0", "1.1.0"])),
    restart: vi.fn(() => Promise.resolve()),
    scale: vi.fn(() => Promise.resolve()),
    suspend: vi.fn(() => Promise.resolve()),
    status: vi.fn(() =>
      Promise.resolve({
        installed: true,
        workloads: [
          { name: "web", kind: "Service", ready: 1, desired: 1, instances: [] },
        ],
      })
    ),
  };
  const published: { topic: string; payload: string; retain?: boolean }[] = [];
  const handle = createCommandHandler({
    envId: "local-k8s",
    executor,
    store: createMemoryStore(),
    publish: (topic, payload, options) => {
      published.push({ topic, payload, retain: options?.retain });
      return Promise.resolve();
    },
    now: () => NOW,
  });
  const results = () =>
    published
      .filter((m) => m.topic.includes("/result/"))
      .map((m) => JSON.parse(m.payload) as Result);
  return { executor, handle, published, results };
}

function deployCommand(overrides: Partial<Command> = {}): string {
  return JSON.stringify({
    protocol: PROTOCOL_VERSION,
    requestId: "req_00000001",
    issuedAt: NOW.toISOString(),
    expiresAt: new Date(NOW.getTime() + 60_000).toISOString(),
    action: "deploy",
    target: {
      type: "helm",
      release: "demo-uat",
      namespace: "demo-uat",
      chart: { ref: "oci://registry.local/charts/demo", version: "1.0.0" },
    },
    ...overrides,
  });
}

describe("createCommandHandler", () => {
  it("executes a deploy and publishes logs and a retained result", async () => {
    const { executor, handle, published, results } = setup();
    await handle(deployCommand());

    expect(executor.deploy).toHaveBeenCalledTimes(1);
    expect(results()).toMatchObject([
      { requestId: "req_00000001", status: "succeeded", action: "deploy" },
    ]);
    expect(results()[0]?.snapshot?.workloads).toHaveLength(1);
    expect(
      published.find(
        (m) => m.topic === topics.result("local-k8s", "req_00000001")
      )?.retain
    ).toBe(true);
    expect(
      published.some((m) => m.topic === topics.log("local-k8s", "req_00000001"))
    ).toBe(true);
  });

  it("numbers log lines so cyclops can dedupe them", async () => {
    const { handle, published } = setup();
    await handle(deployCommand());

    const seqs = published
      .filter((m) => m.topic.includes("/log/"))
      .map((m) => (JSON.parse(m.payload) as { seq: number }).seq);
    // 第 0 行是 agent 的接收确认
    expect(seqs).toEqual([0, 1, 2]);
  });

  it("runs a redelivered command only once and replays the result", async () => {
    const { executor, handle, results } = setup();
    await handle(deployCommand());
    await handle(deployCommand());

    expect(executor.deploy).toHaveBeenCalledTimes(1);
    expect(results()).toHaveLength(2);
  });

  it("rejects expired commands without executing", async () => {
    const { executor, handle, results } = setup();
    await handle(
      deployCommand({
        expiresAt: new Date(NOW.getTime() - 1000).toISOString(),
      })
    );

    expect(executor.deploy).not.toHaveBeenCalled();
    expect(results()).toMatchObject([{ status: "failed", rejected: true }]);
  });

  it("rejects targets of a type the protocol no longer has", async () => {
    const { executor, handle, results } = setup();
    await handle(
      JSON.stringify({
        ...JSON.parse(deployCommand()),
        target: {
          type: "compose",
          project: "demo-uat",
          compose: "services: {}",
        },
      })
    );

    expect(executor.deploy).not.toHaveBeenCalled();
    expect(results()).toMatchObject([{ status: "failed", rejected: true }]);
  });

  it("reports invalid commands as rejected and drops garbage", async () => {
    const { executor, handle, results } = setup();
    await handle("not json");
    await handle(
      JSON.stringify({
        requestId: "req_00000002",
        action: "deploy",
        target: { type: "helm", release: "../../etc", namespace: "demo" },
      })
    );

    expect(executor.deploy).not.toHaveBeenCalled();
    expect(results()).toMatchObject([
      { requestId: "req_00000002", status: "failed", rejected: true },
    ]);
  });

  it("reports executor failures", async () => {
    const { executor, handle, results } = setup();
    vi.mocked(executor.deploy).mockRejectedValueOnce(new Error("boom"));
    await handle(deployCommand());

    expect(results()).toMatchObject([{ status: "failed", error: "boom" }]);
  });

  const ref = { type: "helm", release: "demo-uat", namespace: "demo-uat" };

  it("acknowledges mutating commands before running them", async () => {
    const { handle, published } = setup();
    await handle(deployCommand());

    const first = published.find((m) => m.topic.includes("/log/"));
    expect(JSON.parse(first?.payload ?? "{}")).toMatchObject({ seq: 0 });
    expect(first?.payload).toContain("已接收");
  });

  it("streams logs without storing the result for dedupe", async () => {
    const { executor, handle, published, results } = setup();
    const logs = deployCommand({ action: "logs", target: ref } as never);
    await handle(logs);
    await handle(logs);

    expect(executor.logs).toHaveBeenCalledTimes(2);
    expect(executor.status).not.toHaveBeenCalled();
    expect(results()[0]).toMatchObject({ action: "logs", status: "succeeded" });
    expect(
      published.filter((m) => m.topic.includes("/log/")).map((m) => m.payload)
    ).toEqual(expect.arrayContaining([expect.stringContaining("line 2")]));
  });

  it("returns describe output in the result", async () => {
    const { handle, results } = setup();
    await handle(
      deployCommand({
        action: "describe",
        target: ref,
        instance: "demo-uat-web-1",
      } as never)
    );

    expect(results()[0]).toMatchObject({ output: "described" });
  });

  it("runs restart, scale and suspend once each", async () => {
    const { executor, handle, results } = setup();
    await handle(
      deployCommand({
        requestId: "req_restart1",
        action: "restart",
        target: ref,
        service: "web",
      } as never)
    );
    await handle(
      deployCommand({
        requestId: "req_scale001",
        action: "scale",
        target: ref,
        service: "web",
        replicas: 0,
      } as never)
    );
    await handle(
      deployCommand({
        requestId: "req_suspend1",
        action: "suspend",
        target: ref,
        service: "job",
        suspended: true,
      } as never)
    );

    expect(executor.restart).toHaveBeenCalledWith(
      ref,
      "web",
      expect.anything()
    );
    expect(executor.scale).toHaveBeenCalledWith(
      ref,
      "web",
      0,
      expect.anything()
    );
    expect(executor.suspend).toHaveBeenCalledWith(
      ref,
      "job",
      true,
      expect.anything()
    );
    expect(results().map((r) => r.status)).toEqual([
      "succeeded",
      "succeeded",
      "succeeded",
    ]);
  });

  it("rejects service names that could be flags or paths", async () => {
    const { executor, handle, results } = setup();
    await handle(
      deployCommand({
        action: "restart",
        target: ref,
        service: "--all",
      } as never)
    );

    expect(executor.restart).not.toHaveBeenCalled();
    expect(results()[0]).toMatchObject({ rejected: true });
  });

  it("allows status observations but refuses mutations in protected namespaces", async () => {
    const executor = setup().executor;
    const published: string[] = [];
    const handle = createCommandHandler({
      envId: "local-k8s",
      executor,
      store: createMemoryStore(),
      protectedNamespaces: ["kube-system"],
      publish: (_topic, payload) => {
        published.push(payload);
        return Promise.resolve();
      },
      now: () => NOW,
    });
    await handle(
      deployCommand({
        target: {
          type: "helm",
          release: "evil",
          namespace: "kube-system",
          chart: { ref: "oci://example.com/charts/evil", version: "1.0.0" },
        },
      } as never)
    );

    expect(executor.deploy).not.toHaveBeenCalled();
    expect(published.join(" ")).toContain("受保护");
    await handle(
      deployCommand({
        requestId: "observe-protected",
        action: "status",
        target: { type: "helm", namespace: "kube-system", release: "external" },
      })
    );
    expect(executor.status).toHaveBeenCalledWith({
      type: "helm",
      namespace: "kube-system",
      release: "external",
    });
    expect(executor.deploy).not.toHaveBeenCalled();
  });
});
