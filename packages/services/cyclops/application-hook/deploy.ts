import { redeployApplication } from "../application/deploy";
import { ApplicationHookNotFoundError } from "./errors";
import { findSiteByHookToken } from "./token";
import type {
  ApplicationHookDeployResult,
  TriggerApplicationHookDeployInput,
} from "./types";
import { buildHookTaskPaths } from "./url";

export async function triggerApplicationHookDeploy(
  input: TriggerApplicationHookDeployInput
): Promise<ApplicationHookDeployResult> {
  const site = await findSiteByHookToken(input.hookToken);
  if (!site) {
    throw new ApplicationHookNotFoundError();
  }

  const task = await redeployApplication({
    overrides: input.overrides,
    site,
  });

  return {
    paths: buildHookTaskPaths({ hookToken: input.hookToken, taskId: task.id }),
    task,
  };
}
