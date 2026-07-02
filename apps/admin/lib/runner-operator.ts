import "server-only";

import type { ApplicationConfigOperator } from "@/features/application";

export const RUNNER_OPERATOR: ApplicationConfigOperator = {
  id: "ci-runner",
  name: "CI Runner",
};
