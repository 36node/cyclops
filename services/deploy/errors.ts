export class EnvironmentNotFoundError extends Error {
  readonly code = "ENVIRONMENT_NOT_FOUND";

  constructor(message = "集群不存在") {
    super(message);
    this.name = "EnvironmentNotFoundError";
  }
}

export class EnvironmentOfflineError extends Error {
  readonly code = "ENVIRONMENT_OFFLINE";

  constructor(message = "集群的 agent 不在线") {
    super(message);
    this.name = "EnvironmentOfflineError";
  }
}

export class EnvironmentTypeMismatchError extends Error {
  readonly code = "ENVIRONMENT_TYPE_MISMATCH";

  constructor(message = "集群的 agent 类型不支持这个应用") {
    super(message);
    this.name = "EnvironmentTypeMismatchError";
  }
}

export class ReleaseNotFoundError extends Error {
  readonly code = "RELEASE_NOT_FOUND";

  constructor(message = "版本不存在") {
    super(message);
    this.name = "ReleaseNotFoundError";
  }
}

export class ReleaseInvalidError extends Error {
  readonly code = "RELEASE_INVALID";

  constructor(message = "版本内容不合法") {
    super(message);
    this.name = "ReleaseInvalidError";
  }
}

export class ProfileNotFoundError extends Error {
  readonly code = "PROFILE_NOT_FOUND";

  constructor(message = "版本里没有这个 profile") {
    super(message);
    this.name = "ProfileNotFoundError";
  }
}

export class DeploymentInProgressError extends Error {
  readonly code = "DEPLOYMENT_IN_PROGRESS";

  constructor(message = "该应用在这个集群正在部署或卸载中，请稍候") {
    super(message);
    this.name = "DeploymentInProgressError";
  }
}

export class DeploymentNotFoundError extends Error {
  readonly code = "DEPLOYMENT_NOT_FOUND";

  constructor(message = "部署记录不存在") {
    super(message);
    this.name = "DeploymentNotFoundError";
  }
}

export class BrokerUnavailableError extends Error {
  readonly code = "BROKER_UNAVAILABLE";

  constructor(message = "MQTT broker 未连接，暂时无法给 agent 下发指令") {
    super(message);
    this.name = "BrokerUnavailableError";
  }
}

export class AgentTimeoutError extends Error {
  readonly code = "AGENT_TIMEOUT";

  constructor(message = "agent 没有在限定时间内响应") {
    super(message);
    this.name = "AgentTimeoutError";
  }
}

export class AgentRequestError extends Error {
  readonly code = "AGENT_REQUEST_FAILED";

  constructor(message = "agent 执行失败") {
    super(message);
    this.name = "AgentRequestError";
  }
}

export class TargetNotDeployedError extends Error {
  readonly code = "TARGET_NOT_DEPLOYED";

  constructor(message = "应用还没有部署到这个集群") {
    super(message);
    this.name = "TargetNotDeployedError";
  }
}

export class VariableInvalidError extends Error {
  readonly code = "VARIABLE_INVALID";

  constructor(message = "变量不合法") {
    super(message);
    this.name = "VariableInvalidError";
  }
}

export class EnvironmentExistsError extends Error {
  readonly code = "ENVIRONMENT_EXISTS";

  constructor(message = "集群已存在") {
    super(message);
    this.name = "EnvironmentExistsError";
  }
}

export class DeployForbiddenError extends Error {
  readonly code = "DEPLOY_FORBIDDEN";

  constructor(message = "这个 token 没有权限执行该操作") {
    super(message);
    this.name = "DeployForbiddenError";
  }
}

export class AppTokenInvalidError extends Error {
  readonly code = "APP_TOKEN_INVALID";

  constructor(message = "应用 token 的参数不正确") {
    super(message);
    this.name = "AppTokenInvalidError";
  }
}

export class SecretInvalidError extends Error {
  readonly code = "SECRET_INVALID";

  constructor(message = "Secret 的内容不合法") {
    super(message);
    this.name = "SecretInvalidError";
  }
}

export class TargetOwnedError extends Error {
  readonly code = "TARGET_OWNED_BY_ANOTHER_APP";

  constructor(message = "这个部署目标已经属于另一个应用") {
    super(message);
    this.name = "TargetOwnedError";
  }
}

export class AppNotFoundError extends Error {
  readonly code = "APP_NOT_FOUND";

  constructor(message = "应用不存在，或者你没有它所在命名空间的权限") {
    super(message);
    this.name = "AppNotFoundError";
  }
}

export class AppInvalidError extends Error {
  readonly code = "APP_INVALID";

  constructor(message = "应用的内容不合法") {
    super(message);
    this.name = "AppInvalidError";
  }
}

/** 集群、接入这类操作只有管理员能做 */
export class AdminRequiredError extends Error {
  readonly code = "ADMIN_REQUIRED";

  constructor(message = "只有管理员能做这个操作") {
    super(message);
    this.name = "AdminRequiredError";
  }
}

export class NamespaceForbiddenError extends Error {
  readonly code = "NAMESPACE_FORBIDDEN";

  constructor(message = "你不能使用这个命名空间") {
    super(message);
    this.name = "NamespaceForbiddenError";
  }
}

/**
 * 按「应用 × 集群 × profile」或部署记录操作（服务操作、日志、Secret、部署日志）时，
 * 目标不是这个账号能用的命名空间里的应用。不区分「不存在」和「没权限」
 */
export class TargetForbiddenError extends Error {
  readonly code = "TARGET_FORBIDDEN";

  constructor(message = "应用不存在，或者你没有它所在命名空间的权限") {
    super(message);
    this.name = "TargetForbiddenError";
  }
}

export class NamespaceInvalidError extends Error {
  readonly code = "NAMESPACE_INVALID";

  constructor(message = "命名空间不合法") {
    super(message);
    this.name = "NamespaceInvalidError";
  }
}

export class UserTokenInvalidError extends Error {
  readonly code = "USER_TOKEN_INVALID";

  constructor(message = "令牌的参数不正确") {
    super(message);
    this.name = "UserTokenInvalidError";
  }
}

/** CI 按名称部署时，同名的应用绑定的是别的代码库（或者还没绑定）：拦下，等用户在界面上处理 */
export class AppRepositoryMismatchError extends Error {
  readonly code = "APP_REPOSITORY_MISMATCH";

  constructor(message = "这个应用不属于发起部署的代码库") {
    super(message);
    this.name = "AppRepositoryMismatchError";
  }
}

export class AgentCredentialInvalidError extends Error {
  readonly code = "AGENT_CREDENTIAL_INVALID";

  constructor(message = "agent 凭证无效、集群不存在或已吊销") {
    super(message);
    this.name = "AgentCredentialInvalidError";
  }
}

export class MqttJwtNotConfiguredError extends Error {
  readonly code = "MQTT_JWT_NOT_CONFIGURED";

  constructor(message = "没有设置 MQTT_JWT_SECRET，不能签 MQTT token") {
    super(message);
    this.name = "MqttJwtNotConfiguredError";
  }
}

/** 集群的 agent 太旧，不支持这次要用的能力（agent 上报的 features 里没有） */
export class AgentOutdatedError extends Error {
  readonly code = "AGENT_OUTDATED";

  constructor(message = "集群的 agent 版本太旧，先升级 agent") {
    super(message);
    this.name = "AgentOutdatedError";
  }
}
