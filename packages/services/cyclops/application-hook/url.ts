import type { ApplicationPlaybookAction } from "../application";
import type { ApplicationHookTaskPaths } from "./types";

export function buildHookTaskPaths(input: {
  hookToken: string;
  taskId: string;
}): ApplicationHookTaskPaths {
  const hookToken = encodeURIComponent(input.hookToken);
  const taskId = encodeURIComponent(input.taskId);

  return {
    getLogsPath: `/api/hooks/${hookToken}/tasks/${taskId}/logs`,
    getStatusPath: `/api/hooks/${hookToken}/tasks/${taskId}`,
  };
}

export function buildHookActionPath(
  hookToken: string,
  action: ApplicationPlaybookAction
): string {
  return `/api/hooks/${encodeURIComponent(hookToken)}/${action}`;
}
