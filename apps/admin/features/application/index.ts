import "server-only";

import {
  getApplicationDetail as getCyclopsApplicationDetail,
  listApplications as listCyclopsApplications,
} from "@repo/services/cyclops";

export function listApplications() {
  return listCyclopsApplications();
}

export function getApplicationDetail(site: string) {
  return getCyclopsApplicationDetail(site);
}

export type {
  ApplicationDetail,
  ApplicationService,
  ApplicationServiceInstanceStatus,
  ApplicationServiceStatus,
} from "@repo/services/cyclops";
