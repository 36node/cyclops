export class ApplicationNotFoundError extends Error {
  readonly code = "APPLICATION_NOT_FOUND";

  constructor(message = "应用不存在") {
    super(message);
    this.name = "ApplicationNotFoundError";
  }
}

export class ApplicationDeployInProgressError extends Error {
  readonly code = "APPLICATION_DEPLOY_IN_PROGRESS";

  constructor(message = "应用正在部署或卸载中，请稍候") {
    super(message);
    this.name = "ApplicationDeployInProgressError";
  }
}

export class ApplicationNotInstalledError extends Error {
  readonly code = "APPLICATION_NOT_INSTALLED";

  constructor(message = "应用未部署，无需卸载") {
    super(message);
    this.name = "ApplicationNotInstalledError";
  }
}

export class ApplicationTaskNotFoundError extends Error {
  readonly code = "APPLICATION_TASK_NOT_FOUND";

  constructor(message = "应用任务不存在") {
    super(message);
    this.name = "ApplicationTaskNotFoundError";
  }
}

export class ApplicationVariableUnknownError extends Error {
  readonly code = "APPLICATION_VARIABLE_UNKNOWN";

  constructor(variableKey: string) {
    super(`变量 ${variableKey} 不在当前应用配置中`);
    this.name = "ApplicationVariableUnknownError";
  }
}

export class ApplicationVariableNotOverridableError extends Error {
  readonly code = "APPLICATION_VARIABLE_NOT_OVERRIDABLE";

  constructor(variableKey: string) {
    super(`变量 ${variableKey} 不允许覆盖`);
    this.name = "ApplicationVariableNotOverridableError";
  }
}

export class ApplicationVariableEmptyError extends Error {
  readonly code = "APPLICATION_VARIABLE_EMPTY";

  constructor(variableKey: string) {
    super(`变量 ${variableKey} 不允许为空`);
    this.name = "ApplicationVariableEmptyError";
  }
}
