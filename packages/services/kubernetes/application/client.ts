import {
  AppsV1Api,
  BatchV1Api,
  CoreV1Api,
  KubeConfig,
} from "@kubernetes/client-node";

import { env } from "../../env";

let kubeConfig: KubeConfig | undefined;
let apiClients:
  | {
      apps: AppsV1Api;
      batch: BatchV1Api;
      core: CoreV1Api;
    }
  | undefined;

function createKubeConfig() {
  const config = new KubeConfig();

  if (env.KUBERNETES_KUBECONFIG_PATH) {
    config.loadFromFile(env.KUBERNETES_KUBECONFIG_PATH);
  } else if (
    process.env.KUBERNETES_SERVICE_HOST &&
    process.env.KUBERNETES_SERVICE_PORT
  ) {
    config.loadFromCluster();
  } else {
    config.loadFromDefault();
  }

  if (env.KUBERNETES_CONTEXT) {
    config.setCurrentContext(env.KUBERNETES_CONTEXT);
  }

  return config;
}

function getKubeConfig() {
  kubeConfig ??= createKubeConfig();
  return kubeConfig;
}

export function getKubernetesApplicationClients() {
  const config = getKubeConfig();

  apiClients ??= {
    apps: config.makeApiClient(AppsV1Api),
    batch: config.makeApiClient(BatchV1Api),
    core: config.makeApiClient(CoreV1Api),
  };

  return apiClients;
}

export function isKubernetesNotFoundError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 404
  );
}
