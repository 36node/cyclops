import type { Target } from "@repo/agent-protocol";

import { assertAppNotDeleting } from "./app-cleanup";
import { audit } from "./audit";
import { listDeploymentTargets } from "./deployment";
import { TargetNotDeployedError } from "./errors";
import { requestAgent } from "./request";
import type { LogsInput, ServiceActionInput, TargetRef } from "./types";

/**
 * 对已部署目标的即时操作：日志、describe、重启、扩缩容、CronJob 暂停。
 * 目标（release / namespace）一律从部署记录里取，不接受调用方直接传入，
 * 这样界面和 API 只能操作 cyclops 自己部署过的东西。
 */

async function resolveTarget(ref: TargetRef): Promise<Target> {
  // 只取定位用的三个字段：调用方传进来的对象可能还带着指令参数
  const [row] = await listDeploymentTargets({
    appId: ref.appId,
    environmentId: ref.environmentId,
    profile: ref.profile,
  });
  if (!row || row.action !== "deploy") {
    throw new TargetNotDeployedError();
  }
  return row.target;
}

export async function runServiceAction(
  input: ServiceActionInput,
  operator?: string
): Promise<void> {
  await assertAppNotDeleting(input.appId);
  const target = await resolveTarget(input);
  const { appId: _appId, environmentId, profile: _profile, ...command } = input;
  await requestAgent(
    environmentId,
    { ...command, target },
    { timeoutMs: 60_000 }
  );
  await audit(
    "deployment-service",
    `${input.appId}/${environmentId}/${input.profile}/${input.service}:${input.action}`,
    "update",
    operator
  );
}

export async function describeInstance(
  input: TargetRef & { instance: string }
): Promise<string> {
  const target = await resolveTarget(input);
  const result = await requestAgent(input.environmentId, {
    action: "describe",
    target,
    instance: input.instance,
  });
  return result.output ?? "";
}

/**
 * 读取日志，每行通过 onLine 交付。followSeconds > 0 时持续这么久后返回；
 * 要继续跟随由调用方带上 sinceTime 再调一次。
 */
export async function readLogs(
  input: LogsInput,
  onLine: (line: string) => void
): Promise<void> {
  const target = await resolveTarget(input);
  const followSeconds = input.followSeconds ?? 0;
  await requestAgent(
    input.environmentId,
    {
      action: "logs",
      target,
      service: input.service,
      instance: input.instance,
      tail: input.tail ?? 200,
      sinceTime: input.sinceTime,
      followSeconds,
    },
    { timeoutMs: (followSeconds + 20) * 1000, onLog: onLine }
  );
}
