import type {
  KubernetesApplicationPod,
  KubernetesApplicationService,
} from "../../kubernetes";
import type {
  ApplicationDeployStatus,
  ApplicationService,
  ApplicationServiceConfig,
  ApplicationServiceInstance,
  ApplicationServiceStatus,
} from "./types";

function getApplicationServiceStatus(
  service: KubernetesApplicationService | null
): ApplicationServiceStatus {
  if (!service) {
    return "PENDING";
  }

  if (service.type === "CronJob" && service.rawStatus.suspended) {
    return "DISABLED";
  }

  if (service.pods.length === 0) {
    return "STOPPED";
  }

  if (
    service.pods.some(
      (pod) => pod.status === "Error" || pod.status === "CrashLoopBackOff"
    )
  ) {
    return "ERROR";
  }

  if (service.pods.every((pod) => pod.status === "Running")) {
    return "RUNNING";
  }

  if (service.pods.every((pod) => pod.status === "Terminating")) {
    return "TERMINATING";
  }

  if (service.pods.every((pod) => pod.status === "Completed")) {
    return "STOPPED";
  }

  return "RUNNING";
}

function toApplicationServiceInstance(
  pod: KubernetesApplicationPod
): ApplicationServiceInstance {
  return {
    name: pod.name,
    status: pod.status,
  };
}

export function toApplicationService(
  config: ApplicationServiceConfig,
  service: KubernetesApplicationService | null
): ApplicationService {
  return {
    createdAt: service?.createdAt ?? null,
    image: service?.image ?? null,
    instances: service?.pods.map(toApplicationServiceInstance) ?? [],
    isDeployed: service !== null,
    name: service?.name || config.name,
    status: getApplicationServiceStatus(service),
    type: config.type,
    version: service?.version ?? null,
  };
}

export function getApplicationDeployStatus(
  services: ApplicationService[]
): ApplicationDeployStatus {
  return services.some((service) => service.isDeployed)
    ? "DEPLOYED"
    : "UNDEPLOYED";
}
