import "server-only";

import {
  getApplicationDetail as getCyclopsApplicationDetail,
  getApplicationInstanceDescribe as getCyclopsApplicationInstanceDescribe,
  getApplicationInstanceLogs as getCyclopsApplicationInstanceLogs,
  listApplications as listCyclopsApplications,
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

export type {
  ApplicationDetail,
  ApplicationInstanceDescribe,
  ApplicationInstanceLogs,
  ApplicationInstanceRef,
  ApplicationService,
  ApplicationServiceInstanceStatus,
  ApplicationServiceStatus,
  LogEntry,
  LogQueryMode,
} from "@repo/services/cyclops";
