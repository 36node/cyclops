import "server-only";

import {
  deployApplication as deployCyclopsApplication,
  disableCronJobApplicationService as disableCyclopsCronJobApplicationService,
  enableCronJobApplicationService as enableCyclopsCronJobApplicationService,
  getApplicationDetail as getCyclopsApplicationDetail,
  getApplicationInstanceDescribe as getCyclopsApplicationInstanceDescribe,
  getApplicationInstanceLogs as getCyclopsApplicationInstanceLogs,
  getApplicationVariablesDetail as getCyclopsApplicationVariablesDetail,
  listApplications as listCyclopsApplications,
  redeployApplication as redeployCyclopsApplication,
  restartApplicationService as restartCyclopsApplicationService,
  stopApplicationService as stopCyclopsApplicationService,
  uninstallApplication as uninstallCyclopsApplication,
} from "@repo/services/cyclops";

export function listApplications() {
  return listCyclopsApplications();
}

export function getApplicationDetail(site: string) {
  return getCyclopsApplicationDetail(site);
}

export const getApplicationInstanceDescribe =
  getCyclopsApplicationInstanceDescribe;

export const getApplicationInstanceLogs = getCyclopsApplicationInstanceLogs;

export const getApplicationVariablesDetail =
  getCyclopsApplicationVariablesDetail;

export function deployApplication(
  ...args: Parameters<typeof deployCyclopsApplication>
) {
  return deployCyclopsApplication(...args);
}

export function redeployApplication(
  ...args: Parameters<typeof redeployCyclopsApplication>
) {
  return redeployCyclopsApplication(...args);
}

export function uninstallApplication(
  ...args: Parameters<typeof uninstallCyclopsApplication>
) {
  return uninstallCyclopsApplication(...args);
}

export function stopApplicationService(
  ...args: Parameters<typeof stopCyclopsApplicationService>
) {
  return stopCyclopsApplicationService(...args);
}

export function restartApplicationService(
  ...args: Parameters<typeof restartCyclopsApplicationService>
) {
  return restartCyclopsApplicationService(...args);
}

export function enableCronJobApplicationService(
  ...args: Parameters<typeof enableCyclopsCronJobApplicationService>
) {
  return enableCyclopsCronJobApplicationService(...args);
}

export function disableCronJobApplicationService(
  ...args: Parameters<typeof disableCyclopsCronJobApplicationService>
) {
  return disableCyclopsCronJobApplicationService(...args);
}

export type {
  ApplicationDeployTaskSummary,
  ApplicationDetail,
  ApplicationExtraVarConfig,
  ApplicationExtraVarInputConfig,
  ApplicationInstanceDescribe,
  ApplicationInstanceLogs,
  ApplicationInstanceRef,
  ApplicationService,
  ApplicationServiceActionInput,
  ApplicationServiceInstanceStatus,
  ApplicationServiceStatus,
  ApplicationVariableField,
  ApplicationVariableOverrides,
  ApplicationVariablesDetail,
  DeployApplicationInput,
  LogEntry,
  LogQueryMode,
  UninstallApplicationInput,
} from "@repo/services/cyclops";
