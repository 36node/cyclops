import "server-only";

import {
  disableCronJobApplicationService as disableCyclopsCronJobApplicationService,
  enableCronJobApplicationService as enableCyclopsCronJobApplicationService,
  getApplicationDetail as getCyclopsApplicationDetail,
  getApplicationInstanceDescribe as getCyclopsApplicationInstanceDescribe,
  getApplicationInstanceLogs as getCyclopsApplicationInstanceLogs,
  listApplications as listCyclopsApplications,
  restartApplicationService as restartCyclopsApplicationService,
  stopApplicationService as stopCyclopsApplicationService,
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
  ApplicationDetail,
  ApplicationInstanceDescribe,
  ApplicationInstanceLogs,
  ApplicationInstanceRef,
  ApplicationService,
  ApplicationServiceActionInput,
  ApplicationServiceInstanceStatus,
  ApplicationServiceStatus,
  LogEntry,
  LogQueryMode,
} from "@repo/services/cyclops";
