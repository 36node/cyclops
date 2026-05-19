import {
  restartApplicationService as restartKubernetesApplicationService,
  setCronJobApplicationServiceSuspended,
  stopApplicationService as stopKubernetesApplicationService,
} from "../../kubernetes";
import { getApplicationConfig } from "./config";
import type { ApplicationServiceConfig } from "./types";

export type ApplicationServiceActionInput = {
  serviceName: string;
  serviceType: ApplicationServiceConfig["type"];
  site: string;
};

async function getApplicationServiceActionContext({
  serviceName,
  serviceType,
  site,
}: ApplicationServiceActionInput) {
  const application = await getApplicationConfig(site);
  if (!application) {
    throw new Error("应用不存在");
  }

  const service =
    application.services.find(
      (item) => item.name === serviceName && item.type === serviceType
    ) ?? null;
  if (!service) {
    throw new Error("服务不存在或不在当前应用配置中");
  }

  return {
    namespace: application.namespace,
    service,
  };
}

export async function stopApplicationService(
  input: ApplicationServiceActionInput
) {
  const context = await getApplicationServiceActionContext(input);
  await stopKubernetesApplicationService(context);
}

export async function restartApplicationService(
  input: ApplicationServiceActionInput
) {
  const context = await getApplicationServiceActionContext(input);
  await restartKubernetesApplicationService(context);
}

export async function enableCronJobApplicationService(
  input: ApplicationServiceActionInput
) {
  const context = await getApplicationServiceActionContext(input);
  await setCronJobApplicationServiceSuspended({
    ...context,
    suspended: false,
  });
}

export async function disableCronJobApplicationService(
  input: ApplicationServiceActionInput
) {
  const context = await getApplicationServiceActionContext(input);
  await setCronJobApplicationServiceSuspended({
    ...context,
    suspended: true,
  });
}
