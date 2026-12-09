/** 当前操作的账号。单独成文件，让 user-token 不依赖 namespace（后者会调 agent）。 */
export type Viewer = {
  /** 账号的登录名 */
  username: string;
  /** 管理员：能看集群监控、管理命名空间 */
  isAdmin: boolean;
};
