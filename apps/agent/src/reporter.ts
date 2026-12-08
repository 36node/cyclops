import {
  createTopics,
  PROTOCOL_VERSION,
  type Snapshot,
  type StateEvent,
  type Target,
  type Topics,
  targetKey,
} from "@repo/agent-protocol";

import type { PublishFn } from "./agent";
import type { Executor } from "./executors/types";

/** 状态没变化时也至少这么久重发一次，让 cyclops 知道快照还是新的 */
const REFRESH_MS = 30_000;

export type ReporterDeps = {
  envId: string;
  /** topic 前缀以控制端为准（ADR-0008），默认 cyclops */
  topics?: Topics;
  executor: Executor;
  publish: PublishFn;
  now?: () => Date;
};

type Reported = { target: Target; fingerprint: string; at: number };

/**
 * 主动上报本集群里各目标的工作负载状态（ADR-0002：状态由 agent 推送，
 * cyclops 不需要为了展示而请求）。每次 tick：发现受管目标 → 查快照 →
 * 有变化或距上次上报超过 REFRESH_MS 就发布（retained）。目标消失时上报未安装并清掉 retained。
 */
export function createReporter(deps: ReporterDeps) {
  const now = deps.now ?? (() => new Date());
  const topics = deps.topics ?? createTopics();
  const reported = new Map<string, Reported>();
  let running: Promise<void> | undefined;
  let rerun = false;

  async function publishState(target: Target, snapshot: Snapshot) {
    const event: StateEvent = {
      protocol: PROTOCOL_VERSION,
      envId: deps.envId,
      target,
      snapshot,
      at: now().toISOString(),
    };
    await deps.publish(
      topics.state(deps.envId, targetKey(target)),
      JSON.stringify(event),
      { retain: true }
    );
  }

  async function reportTarget(target: Target) {
    const key = targetKey(target);
    const snapshot = await deps.executor.status(target);
    const fingerprint = JSON.stringify(snapshot);
    const previous = reported.get(key);
    const fresh =
      previous?.fingerprint === fingerprint &&
      now().getTime() - previous.at < REFRESH_MS;
    if (fresh) {
      return;
    }
    await publishState(target, snapshot);
    reported.set(key, { target, fingerprint, at: now().getTime() });
  }

  async function reportGone(key: string, target: Target) {
    await publishState(target, { installed: false, workloads: [] });
    // 清掉 retained，cyclops 重连后不会再收到已卸载目标的旧状态
    await deps.publish(topics.state(deps.envId, key), "", { retain: true });
    reported.delete(key);
  }

  async function tick() {
    const targets = await deps.executor.list();
    const current = new Set(targets.map(targetKey));

    for (const target of targets) {
      try {
        await reportTarget(target);
      } catch (error) {
        console.error(
          `[agent] 上报 ${targetKey(target)} 状态失败:`,
          error instanceof Error ? error.message : error
        );
      }
    }
    for (const [key, entry] of reported) {
      if (!current.has(key)) {
        await reportGone(key, entry.target);
      }
    }
  }

  /** 执行一轮上报。上一轮还没结束时不并发，结束后再补一轮。 */
  function run(): Promise<void> {
    if (running) {
      rerun = true;
      return running;
    }
    running = tick()
      .catch((error: unknown) => {
        console.error(
          "[agent] 状态上报失败:",
          error instanceof Error ? error.message : error
        );
      })
      .finally(() => {
        running = undefined;
        if (rerun) {
          rerun = false;
          run();
        }
      });
    return running;
  }

  return { run };
}
