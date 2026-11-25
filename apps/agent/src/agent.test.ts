import {
  type Command,
  PROTOCOL_VERSION,
  type Result,
  topics,
} from "@repo/agent-protocol";
import { describe, expect, it, vi } from "vitest";

import { createCommandHandler } from "./agent";
import type { Executor } from "./executors/types";
import { createMemoryStore } from "./store";

const NOW = new Date("2026-11-25T10:00:00.000Z");

function setup(type: Executor["type"] = "compose") {
  const executor: Executor = {
    type,
    deploy: vi.fn((_target, log) => {
      log("deploying");
      log("deployed");
      return Promise.resolve();
    }),
    uninstall: vi.fn(() => Promise.resolve()),
    list: vi.fn(() => Promise.resolve([])),
    status: vi.fn(() =>
      Promise.resolve({
        installed: true,
        workloads: [{ name: "web", kind: "Service", ready: 1, desired: 1 }],
      })
    ),
  };
  const published: { topic: string; payload: string; retain?: boolean }[] = [];
  const handle = createCommandHandler({
    envId: "local-docker",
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
    target: { type: "compose", project: "demo-uat", compose: "services: {}" },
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
        (m) => m.topic === topics.result("local-docker", "req_00000001")
      )?.retain
    ).toBe(true);
    expect(
      published.some(
        (m) => m.topic === topics.log("local-docker", "req_00000001")
      )
    ).toBe(true);
  });

  it("numbers log lines so cyclops can dedupe them", async () => {
    const { handle, published } = setup();
    await handle(deployCommand());

    const seqs = published
      .filter((m) => m.topic.includes("/log/"))
      .map((m) => (JSON.parse(m.payload) as { seq: number }).seq);
    expect(seqs).toEqual([0, 1]);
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

  it("rejects targets of another type", async () => {
    const { executor, handle, results } = setup("helm");
    await handle(deployCommand());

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
        target: { type: "compose", project: "../../etc" },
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
});
