import type {
  KubernetesApplicationPod,
  KubernetesApplicationService,
} from "@repo/kubernetes";

import type {
  ApplicationService,
  ApplicationServiceConfig,
  ApplicationServiceInstance,
  ApplicationServiceStatus,
} from "./types";

function getCronJobServiceStatus(
  service: KubernetesApplicationService
): ApplicationServiceStatus | undefined {
  if (service.rawStatus.suspended) {
    return "DISABLED";
  }

  switch (service.rawStatus.lastJobStatus) {
    case "Error":
      return "ERROR";
    case "Running":
      return "RUNNING";
    case "Terminating":
      return "TERMINATING";
    case "Completed":
      return "STOPPED";
    default:
      return;
  }
}

function getApplicationServiceStatus(
  service: KubernetesApplicationService | null
): ApplicationServiceStatus {
  if (!service) {
    return "PENDING";
  }

  if (service.type === "CronJob") {
    const cronJobStatus = getCronJobServiceStatus(service);
    if (cronJobStatus) {
      return cronJobStatus;
    }
  }

  if (service.pods.length === 0) {
    return "STOPPED";
  }

  if (service.pods.some((pod) => pod.status === "Error")) {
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
