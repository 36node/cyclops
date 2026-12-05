/** 一个应用在集群里的位置：监控和日志都按「集群 + namespace + Pod 名前缀」限定 */
export type AppMonitoringTarget = {
  clusterId: string;
  namespace: string;
  release: string;
};

// 拼进 PromQL / LogQL 的值只允许 K8s 名字的字符
export const K8S_NAME_PATTERN = /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/;

export class AppMonitoringError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AppMonitoringError";
  }
}

export function assertTarget(target: AppMonitoringTarget): void {
  if (
    !(
      K8S_NAME_PATTERN.test(target.namespace) &&
      K8S_NAME_PATTERN.test(target.release)
    )
  ) {
    throw new AppMonitoringError("namespace 或 release 名不合法");
  }
}
