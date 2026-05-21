import {
  getApplicationServiceStatus as getKubernetesApplicationServiceStatus,
  namespaceExists,
} from "../../kubernetes";
import { getApplicationConfig } from "./config";
import { getLatestApplicationDeployTask } from "./deploy";
import { toApplicationService } from "./status";
import type { ApplicationDetail } from "./types";

export async function getApplicationDetail(
  site: string
): Promise<ApplicationDetail | null> {
  const config = await getApplicationConfig(site);
  if (!config) {
    return null;
  }

  const deployTask = await getLatestApplicationDeployTask(site);
  const namespaceReady = await namespaceExists(config.namespace);

  // 部署态以 namespace 是否存在为准：namespace 存在即视为已部署，避免
  // 卸载过程中 Service 已删除但 Pod 仍在 Terminating 时被误判为未部署
  // 从而触发新的部署任务，导致 helm install 与正在收尾的资源冲突。
  if (!namespaceReady) {
    const services = config.services.map((service) =>
      toApplicationService(service, null)
    );
    return {
      deployStatus: "UNDEPLOYED",
      deployTask,
      isDeployed: false,
      name: config.name,
      namespace: config.namespace,
      services,
      site: config.site,
    };
  }

  const services = await Promise.all(
    config.services.map(async (service) =>
      toApplicationService(
        service,
        await getKubernetesApplicationServiceStatus({
          namespace: config.namespace,
          service,
        })
      )
    )
  );

  return {
    deployStatus: "DEPLOYED",
    deployTask,
    isDeployed: true,
    name: config.name,
    namespace: config.namespace,
    services,
    site: config.site,
  };
}
