import {
  PROTOCOL_VERSION,
  targetKey,
  targetSchema,
} from "@repo/agent-protocol";
import { DeploymentStatus, db } from "@repo/db";

import { recordTargetState } from "./deployment";
import { requestAgent } from "./request";

const REFRESH_AFTER_MS = 60_000;
const BATCH_SIZE = 5;
const running = new Map<string, Promise<void>>();

/** Repair missing reports after an agent restart, including releases removed outside Cyclops. */
async function reconcile(environmentId: string): Promise<void> {
  const [deployments, states, observed] = await Promise.all([
    db.deployment.findMany({
      where: { environmentId },
      orderBy: { createdAt: "desc" },
      distinct: ["appId", "profile"],
      select: { target: true, status: true },
    }),
    db.targetState.findMany({ where: { environmentId } }),
    db.app.findMany({
      where: { environmentId, externallyManaged: true },
      select: { namespace: true, release: true },
    }),
  ]);
  const freshAfter = Date.now() - REFRESH_AFTER_MS;
  const fresh = new Set(
    states
      .filter((state) => state.reportedAt.getTime() > freshAfter)
      .map((state) => state.key)
  );
  const targets = new Map(
    deployments
      .filter((entry) => entry.status !== DeploymentStatus.PENDING)
      .map((entry) => {
        const target = targetSchema.parse(entry.target);
        return [targetKey(target), target] as const;
      })
      .filter(([key]) => !fresh.has(key))
  );
  for (const app of observed) {
    const target = {
      type: "helm" as const,
      namespace: app.namespace,
      release: app.release,
    };
    if (!fresh.has(targetKey(target))) {
      targets.set(targetKey(target), target);
    }
  }
  const missing = [...targets.values()];
  for (let offset = 0; offset < missing.length; offset += BATCH_SIZE) {
    await Promise.allSettled(
      missing.slice(offset, offset + BATCH_SIZE).map(async (target) => {
        const result = await requestAgent(environmentId, {
          action: "status",
          target,
        });
        if (result.snapshot) {
          await recordTargetState({
            protocol: PROTOCOL_VERSION,
            envId: environmentId,
            target,
            snapshot: result.snapshot,
            at: new Date().toISOString(),
          });
        }
      })
    );
  }
}

/** Heartbeats schedule recovery without blocking MQTT result delivery or overlapping scans. */
export function reconcileMissingStates(environmentId: string): Promise<void> {
  const existing = running.get(environmentId);
  if (existing) {
    return existing;
  }
  const task = reconcile(environmentId).finally(() =>
    running.delete(environmentId)
  );
  running.set(environmentId, task);
  return task;
}
