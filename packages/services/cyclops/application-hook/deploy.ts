import { redeployApplication } from "../application/deploy";
import { ApplicationHookNotFoundError } from "./errors";
import { findApplicationIdByHookToken } from "./token";
import type {
  ApplicationHookDeployResult,
  TriggerApplicationHookDeployInput,
} from "./types";
import { buildHookTaskPaths } from "./url";

export async function triggerApplicationHookDeploy(
  input: TriggerApplicationHookDeployInput
): Promise<ApplicationHookDeployResult> {
  const applicationId = await findApplicationIdByHookToken(input.hookToken);
  if (!applicationId) {
    throw new ApplicationHookNotFoundError();
  }

  const task = await redeployApplication({
    appId: applicationId,
    overrides: input.overrides,
  });

  return {
    paths: buildHookTaskPaths({ hookToken: input.hookToken, taskId: task.id }),
    task,
  };
}
