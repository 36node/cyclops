export class ApplicationHookNotFoundError extends Error {
  readonly code = "APPLICATION_HOOK_NOT_FOUND";

  constructor() {
    super("hook token 无效");
    this.name = "ApplicationHookNotFoundError";
  }
}

export class ApplicationHookTaskNotFoundError extends Error {
  readonly code = "APPLICATION_HOOK_TASK_NOT_FOUND";

  constructor() {
    super("任务不存在或不属于该 hook token");
    this.name = "ApplicationHookTaskNotFoundError";
  }
}
