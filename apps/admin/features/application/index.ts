import "server-only";

import {
  createApplication as createCyclopsApplication,
  deleteApplication as deleteCyclopsApplication,
  deployApplication as deployCyclopsApplication,
  disableCronJobApplicationService as disableCyclopsCronJobApplicationService,
  enableCronJobApplicationService as enableCyclopsCronJobApplicationService,
  getApplicationConfig as getCyclopsApplicationConfig,
  getApplicationDetail as getCyclopsApplicationDetail,
  getApplicationInstanceDescribe as getCyclopsApplicationInstanceDescribe,
  getApplicationInstanceLogs as getCyclopsApplicationInstanceLogs,
  getApplicationServiceDescribe as getCyclopsApplicationServiceDescribe,
  getApplicationServiceLogs as getCyclopsApplicationServiceLogs,
  getApplicationVariablesDetail as getCyclopsApplicationVariablesDetail,
  getLatestApplicationDeployTask as getCyclopsLatestApplicationDeployTask,
  getLatestApplicationOperationLogTasks as getCyclopsLatestApplicationOperationLogTasks,
  getOrCreateApplicationHook as getOrCreateCyclopsApplicationHook,
  listApplications as listCyclopsApplications,
  redeployApplication as redeployCyclopsApplication,
  regenerateApplicationHook as regenerateCyclopsApplicationHook,
  restartApplicationService as restartCyclopsApplicationService,
  stopApplicationService as stopCyclopsApplicationService,
  streamApplicationInstanceLogs as streamCyclopsApplicationInstanceLogs,
  streamApplicationServiceLogs as streamCyclopsApplicationServiceLogs,
  uninstallApplication as uninstallCyclopsApplication,
  updateApplication as updateCyclopsApplication,
} from "@repo/services/cyclops";

export function listApplications(
  ...args: Parameters<typeof listCyclopsApplications>
) {
  return listCyclopsApplications(...args);
}

export function createApplication(
  ...args: Parameters<typeof createCyclopsApplication>
) {
  return createCyclopsApplication(...args);
}

export function updateApplication(
  ...args: Parameters<typeof updateCyclopsApplication>
) {
  return updateCyclopsApplication(...args);
}

export function deleteApplication(
  ...args: Parameters<typeof deleteCyclopsApplication>
) {
  return deleteCyclopsApplication(...args);
}

export function getApplicationDetail(appId: string) {
  return getCyclopsApplicationDetail(appId);
}

export const getApplicationConfig = getCyclopsApplicationConfig;

export function getLatestApplicationDeployTask(
  ...args: Parameters<typeof getCyclopsLatestApplicationDeployTask>
) {
  return getCyclopsLatestApplicationDeployTask(...args);
}

export function getLatestApplicationOperationLogTasks(
  ...args: Parameters<typeof getCyclopsLatestApplicationOperationLogTasks>
) {
  return getCyclopsLatestApplicationOperationLogTasks(...args);
}

export const getApplicationInstanceDescribe =
  getCyclopsApplicationInstanceDescribe;

export const getApplicationInstanceLogs = getCyclopsApplicationInstanceLogs;

export const getApplicationServiceDescribe =
  getCyclopsApplicationServiceDescribe;

export const getApplicationServiceLogs = getCyclopsApplicationServiceLogs;

export const getApplicationVariablesDetail =
  getCyclopsApplicationVariablesDetail;

export const getOrCreateApplicationHook = getOrCreateCyclopsApplicationHook;

export const regenerateApplicationHook = regenerateCyclopsApplicationHook;

export const streamApplicationInstanceLogs =
  streamCyclopsApplicationInstanceLogs;

export const streamApplicationServiceLogs = streamCyclopsApplicationServiceLogs;

export {
  ApplicationTaskNotFoundError,
  buildHookActionPath,
  streamApplicationDeployTaskLogs,
} from "@repo/services/cyclops";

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
  ApplicationConfig,
  ApplicationConfigOperator,
  ApplicationDeployTaskSummary,
  ApplicationDetail,
  ApplicationExtraVarConfig,
  ApplicationExtraVarInputConfig,
  ApplicationHookSummary,
  ApplicationInstanceDescribe,
  ApplicationInstanceLogs,
  ApplicationInstanceRef,
  ApplicationOperationLogTaskSummary,
  ApplicationOperationLogTasks,
  ApplicationPlaybookAction,
  ApplicationService,
  ApplicationServiceActionInput,
  ApplicationServiceDescribe,
  ApplicationServiceInstanceStatus,
  ApplicationServiceLogs,
  ApplicationServiceRef,
  ApplicationServiceStatus,
  ApplicationVariableField,
  ApplicationVariableOverrides,
  ApplicationVariablesDetail,
  DeployApplicationInput,
  ListApplicationsInput,
  LogEntry,
  LogQueryMode,
  UninstallApplicationInput,
} from "@repo/services/cyclops";
