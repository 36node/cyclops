import {
  redeployApplication,
  uninstallApplication,
} from "../application/deploy";
import { ApplicationHookNotFoundError } from "./errors";
import { findApplicationIdByHookToken } from "./token";
import type {
  ApplicationHookTriggerResult,
  TriggerApplicationHookActionInput,
} from "./types";
import { buildHookTaskPaths } from "./url";

export async function triggerApplicationHookAction(
  input: TriggerApplicationHookActionInput
): Promise<ApplicationHookTriggerResult> {
  const applicationId = await findApplicationIdByHookToken(input.hookToken);
  if (!applicationId) {
    throw new ApplicationHookNotFoundError();
  }

  const task =
    input.action === "uninstall"
      ? await uninstallApplication({ appId: applicationId })
      : await redeployApplication({
          appId: applicationId,
          overrides: input.overrides,
        });

  return {
    paths: buildHookTaskPaths({ hookToken: input.hookToken, taskId: task.id }),
    task,
  };
}
