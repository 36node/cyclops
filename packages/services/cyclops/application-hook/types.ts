import type { ApplicationVariableOverrides } from "../application";
import type { Task } from "../db";

export type { ApplicationHook } from "../db";

export type ApplicationHookSummary = {
  site: string;
  token: string;
};

export type TriggerApplicationHookDeployInput = {
  hookToken: string;
  overrides?: ApplicationVariableOverrides;
};

export type ApplicationHookTaskRef = {
  hookToken: string;
  taskId: string;
};

export type ApplicationHookDeployResult = {
  task: Task;
  paths: ApplicationHookTaskPaths;
};

export type ApplicationHookTaskPaths = {
  getStatusPath: string;
  getLogsPath: string;
};
