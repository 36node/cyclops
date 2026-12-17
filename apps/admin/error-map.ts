export const errorMap: Record<string, string> = {
  // Auth 错误码
  LOGIN_INVALID: "账号或密码错误",
  RATE_LIMITED: "操作过于频繁，请稍后重试",
  AUTH_FAILED: "账号或密码错误",
  NOT_FOUND: "记录不存在或已被删除",
  ENVIRONMENT_DELETE_CONFIRMATION: "请输入完整的集群 ID 确认删除",
  UNIQUE_CONSTRAINT: "记录已存在，请刷新后重试",
};
