import {
  createTopics,
  type StateEvent,
  type Target,
} from "@repo/agent-protocol";
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "./executors/types";
import { createReporter } from "./reporter";

const topics = createTopics();

const target: Target = {
  type: "helm",
  release: "demo-uat",
  namespace: "demo-uat",
};
const topic = topics.state("local-k8s", "helm.demo-uat.demo-uat");

function setup() {
  let time = new Date("2026-11-25T10:00:00.000Z").getTime();
  let targets: Target[] = [target];
  let ready = 0;
  const executor: Executor = {
    type: "helm",
    deploy: vi.fn(() => Promise.resolve()),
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
    list: vi.fn(() => Promise.resolve(targets)),
    logs: vi.fn(() => Promise.resolve()),
    describe: vi.fn(() => Promise.resolve("")),
    chartValues: vi.fn(() => Promise.resolve("")),
    chartVersions: vi.fn(() => Promise.resolve(["1.2.0", "1.1.0"])),
    restart: vi.fn(() => Promise.resolve()),
    scale: vi.fn(() => Promise.resolve()),
    suspend: vi.fn(() => Promise.resolve()),
    status: vi.fn(() =>
      Promise.resolve({
        installed: true,
        workloads: [
          { name: "web", kind: "Service", ready, desired: 1, instances: [] },
        ],
      })
    ),
  };
  const published: { topic: string; payload: string; retain?: boolean }[] = [];
  const reporter = createReporter({
    envId: "local-k8s",
    executor,
    publish: (publishTopic, payload, options) => {
      published.push({ topic: publishTopic, payload, retain: options?.retain });
      return Promise.resolve();
    },
    now: () => new Date(time),
  });
  return {
    reporter,
    published,
    advance: (ms: number) => {
      time += ms;
    },
    setReady: (value: number) => {
      ready = value;
    },
    setTargets: (value: Target[]) => {
      targets = value;
    },
  };
}

describe("createReporter", () => {
  it("publishes a retained snapshot for each managed target", async () => {
    const { reporter, published } = setup();
    await reporter.run();

    expect(published).toHaveLength(1);
    expect(published[0]).toMatchObject({ topic, retain: true });
    const event = JSON.parse(published[0]?.payload ?? "") as StateEvent;
    expect(event.target).toEqual(target);
    expect(event.snapshot.workloads[0]).toMatchObject({ ready: 0, desired: 1 });
  });

  it("publishes again only on change or after the refresh interval", async () => {
    const { reporter, published, advance, setReady } = setup();
    await reporter.run();
    await reporter.run();
    expect(published).toHaveLength(1);

    setReady(1);
    await reporter.run();
    expect(published).toHaveLength(2);

    advance(31_000);
    await reporter.run();
    expect(published).toHaveLength(3);
  });

  it("reports a vanished target as not installed and clears the retained state", async () => {
    const { reporter, published, setTargets } = setup();
    await reporter.run();
    setTargets([]);
    await reporter.run();

    const gone = JSON.parse(published[1]?.payload ?? "") as StateEvent;
    expect(gone.snapshot.installed).toBe(false);
    expect(published[2]).toMatchObject({ topic, payload: "", retain: true });
  });
});
