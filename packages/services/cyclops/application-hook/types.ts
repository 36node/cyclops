import type {
  ApplicationPlaybookAction,
  ApplicationVariableOverrides,
} from "../application";
import type { Task } from "../db";

export type { ApplicationHook } from "../db";

export type ApplicationHookSummary = {
  applicationId: string;
  token: string;
};

export type TriggerApplicationHookActionInput = {
  hookToken: string;
  action: ApplicationPlaybookAction;
  overrides?: ApplicationVariableOverrides;
};

export type ApplicationHookTaskRef = {
  hookToken: string;
  taskId: string;
};

export type ApplicationHookTriggerResult = {
  task: Task;
  paths: ApplicationHookTaskPaths;
};

export type ApplicationHookTaskPaths = {
  getStatusPath: string;
  getLogsPath: string;
};
