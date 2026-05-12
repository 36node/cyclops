import "server-only";

import { listApplications as listCyclopsApplications } from "@repo/services/cyclops";

export function listApplications() {
  return listCyclopsApplications();
}
