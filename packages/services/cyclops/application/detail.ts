import {
  getApplicationServiceStatus as getKubernetesApplicationServiceStatus,
  getNamespacePhase,
} from "@repo/kubernetes";

import { getApplicationConfig } from "./config";
import { getCurrentApplicationDeployTask } from "./deploy";
import { toApplicationService } from "./status";
import type { ApplicationDetail } from "./types";

export async function getApplicationDetail(
  appId: string
): Promise<ApplicationDetail | null> {
  const config = await getApplicationConfig(appId);
  if (!config) {
    return null;
  }

  const deployTask = await getCurrentApplicationDeployTask(appId);
  const namespacePhase = await getNamespacePhase(config.namespace);

  if (namespacePhase === "NOT_FOUND") {
    const services = config.services.map((service) =>
      toApplicationService(service, null)
    );
    return {
      deployStatus: "UNDEPLOYED",
      deployTask,
      id: config.id,
      isDeployed: false,
      name: config.name,
      namespace: config.namespace,
      services,
      site: config.playbook.site,
    };
  }

  // namespace 删除是异步的。Terminating 阶段资源可能已被清理完，但 namespace
  // 仍会被 Kubernetes 读到，此时保持列表页并展示卸载中，避免短暂跳成待部署。
  if (namespacePhase === "TERMINATING") {
    const services = config.services.map((service) =>
      toApplicationService(service, null)
    );
    return {
      deployStatus: "TERMINATING",
      deployTask,
      id: config.id,
      isDeployed: true,
      name: config.name,
      namespace: config.namespace,
      services,
      site: config.playbook.site,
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
    id: config.id,
    isDeployed: true,
    name: config.name,
    namespace: config.namespace,
    services,
    site: config.playbook.site,
  };
}
