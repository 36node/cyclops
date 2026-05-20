"use client";

import useSWR from "swr";

import { listProjectOptionsAction } from "./action";

export const CONTAINER_PROJECT_OPTIONS_KEY = "container-project-options";

export function useProjectOptions() {
  const swrKey = [CONTAINER_PROJECT_OPTIONS_KEY] as const;
  return useSWR(swrKey, () => listProjectOptionsAction());
}
