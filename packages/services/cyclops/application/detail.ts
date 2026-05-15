import {
  getApplicationServiceStatus as getKubernetesApplicationServiceStatus,
  namespaceExists,
} from "../../kubernetes";
import { getApplicationConfig } from "./config";
import { getApplicationDeployStatus, toApplicationService } from "./status";
import type { ApplicationDetail } from "./types";

export async function getApplicationDetail(
  site: string
): Promise<ApplicationDetail | null> {
  const config = await getApplicationConfig(site);
  if (!config) {
    return null;
  }

  const namespaceReady = await namespaceExists(config.namespace);
  if (!namespaceReady) {
    const services = config.services.map((service) =>
      toApplicationService(service, null)
    );
    return {
      deployStatus: "UNDEPLOYED",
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
  const deployStatus = getApplicationDeployStatus(services);

  return {
    deployStatus,
    isDeployed: deployStatus === "DEPLOYED",
    name: config.name,
    namespace: config.namespace,
    services,
    site: config.site,
  };
}
