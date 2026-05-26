import type {
  V1Container,
  V1CronJob,
  V1Deployment,
  V1EnvVar,
  V1Pod,
  V1StatefulSet,
} from "@kubernetes/client-node";

import {
  getKubernetesApplicationClients,
  isKubernetesNotFoundError,
} from "./client";
import type { KubernetesApplicationServiceRef } from "./types";

const MANUAL_RESTART_AT = "MANUAL_RESTART_AT";
const ERROR_WAITING_REASONS = new Set([
  "CrashLoopBackOff",
  "ErrImagePull",
  "ImagePullBackOff",
  "InvalidImageName",
  "CreateContainerConfigError",
  "CreateContainerError",
  "RunContainerError",
]);

type KubernetesApplicationServiceActionParams = {
  namespace: string;
  service: KubernetesApplicationServiceRef;
};

type RestartWorkloadParams = KubernetesApplicationServiceActionParams & {
  restartedAt?: Date;
};

function upsertManualRestartEnv(
  containers: V1Container[] | undefined,
  restartedAt: Date
) {
  for (const container of containers ?? []) {
    const env = container.env ?? [];
    const value = restartedAt.toISOString();
    const existing = env.find(
      (item: V1EnvVar) => item.name === MANUAL_RESTART_AT
    );

    if (existing) {
      existing.value = value;
    } else {
      env.push({ name: MANUAL_RESTART_AT, value });
    }

    container.env = env;
  }
}

function assertDeploymentSpec(
  deployment: V1Deployment
): NonNullable<V1Deployment["spec"]> {
  if (!deployment.spec) {
    throw new Error("Deployment spec 缺失");
  }
  return deployment.spec;
}

function assertStatefulSetSpec(
  statefulSet: V1StatefulSet
): NonNullable<V1StatefulSet["spec"]> {
  if (!statefulSet.spec) {
    throw new Error("StatefulSet spec 缺失");
  }
  return statefulSet.spec;
}

function assertCronJobSpec(cronJob: V1CronJob): NonNullable<V1CronJob["spec"]> {
  if (!cronJob.spec) {
    throw new Error("CronJob spec 缺失");
  }
  return cronJob.spec;
}

function labelSelector(matchLabels: Record<string, string> | undefined) {
  const entries = Object.entries(matchLabels ?? {});
  if (entries.length === 0) {
    return;
  }
  return entries
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join(",");
}

function podWaitingReason(pod: V1Pod) {
  return pod.status?.containerStatuses?.find(
    (status) => status.state?.waiting?.reason
  )?.state?.waiting?.reason;
}

function podTerminatedReason(pod: V1Pod) {
  return pod.status?.containerStatuses?.find(
    (status) => status.state?.terminated?.reason
  )?.state?.terminated?.reason;
}

function isErrorPod(pod: V1Pod) {
  const waitingReason = podWaitingReason(pod);
  if (waitingReason && ERROR_WAITING_REASONS.has(waitingReason)) {
    return true;
  }
  return podTerminatedReason(pod) === "Error" || pod.status?.phase === "Failed";
}

async function deletePodIfExists(namespace: string, name: string) {
  const { core } = getKubernetesApplicationClients();
  try {
    await core.deleteNamespacedPod({ name, namespace });
  } catch (error) {
    if (!isKubernetesNotFoundError(error)) {
      throw error;
    }
  }
}

async function deleteStatefulSetErrorPods(
  namespace: string,
  statefulSet: V1StatefulSet
) {
  const selector = labelSelector(statefulSet.spec?.selector?.matchLabels);
  if (!selector) {
    return;
  }

  const { core } = getKubernetesApplicationClients();
  const pods = await core.listNamespacedPod({
    labelSelector: selector,
    namespace,
  });
  const errorPodNames = pods.items
    .filter(isErrorPod)
    .map((pod) => pod.metadata?.name)
    .filter((name): name is string => Boolean(name));

  await Promise.all(
    errorPodNames.map((name) => deletePodIfExists(namespace, name))
  );
}

async function stopDeployment(namespace: string, name: string) {
  const { apps } = getKubernetesApplicationClients();
  const deployment = await apps.readNamespacedDeployment({ name, namespace });
  const spec = assertDeploymentSpec(deployment);

  spec.replicas = 0;

  await apps.replaceNamespacedDeployment({
    body: deployment,
    name,
    namespace,
  });
}

async function stopStatefulSet(namespace: string, name: string) {
  const { apps } = getKubernetesApplicationClients();
  const statefulSet = await apps.readNamespacedStatefulSet({ name, namespace });
  const spec = assertStatefulSetSpec(statefulSet);

  spec.replicas = 0;

  await apps.replaceNamespacedStatefulSet({
    body: statefulSet,
    name,
    namespace,
  });
}

function restartDeploymentBody(deployment: V1Deployment, restartedAt: Date) {
  const spec = assertDeploymentSpec(deployment);
  if ((spec.replicas ?? 1) === 0) {
    spec.replicas = 1;
  }

  upsertManualRestartEnv(spec.template.spec?.containers, restartedAt);

  return deployment;
}

function restartStatefulSetBody(statefulSet: V1StatefulSet, restartedAt: Date) {
  const spec = assertStatefulSetSpec(statefulSet);
  if ((spec.replicas ?? 1) === 0) {
    spec.replicas = 1;
  }

  upsertManualRestartEnv(spec.template.spec?.containers, restartedAt);

  return statefulSet;
}

async function restartDeployment({
  namespace,
  restartedAt,
  service,
}: RestartWorkloadParams) {
  const { apps } = getKubernetesApplicationClients();
  const deployment = await apps.readNamespacedDeployment({
    name: service.name,
    namespace,
  });

  await apps.replaceNamespacedDeployment({
    body: restartDeploymentBody(deployment, restartedAt ?? new Date()),
    name: service.name,
    namespace,
  });
}

async function restartStatefulSet({
  namespace,
  restartedAt,
  service,
}: RestartWorkloadParams) {
  const { apps } = getKubernetesApplicationClients();
  const statefulSet = await apps.readNamespacedStatefulSet({
    name: service.name,
    namespace,
  });

  await apps.replaceNamespacedStatefulSet({
    body: restartStatefulSetBody(statefulSet, restartedAt ?? new Date()),
    name: service.name,
    namespace,
  });
  await deleteStatefulSetErrorPods(namespace, statefulSet);
}

function setCronJobSuspendBody(cronJob: V1CronJob, suspended: boolean) {
  const spec = assertCronJobSpec(cronJob);
  spec.suspend = suspended;
  return cronJob;
}

export async function stopApplicationService({
  namespace,
  service,
}: KubernetesApplicationServiceActionParams) {
  if (service.type === "Deployment") {
    await stopDeployment(namespace, service.name);
    return;
  }

  if (service.type === "StatefulSet") {
    await stopStatefulSet(namespace, service.name);
    return;
  }

  throw new Error("CronJob 不支持停止服务操作");
}

export async function restartApplicationService(params: RestartWorkloadParams) {
  if (params.service.type === "Deployment") {
    await restartDeployment(params);
    return;
  }

  if (params.service.type === "StatefulSet") {
    await restartStatefulSet(params);
    return;
  }

  throw new Error("CronJob 不支持重启服务操作");
}

export async function setCronJobApplicationServiceSuspended({
  namespace,
  service,
  suspended,
}: KubernetesApplicationServiceActionParams & { suspended: boolean }) {
  if (service.type !== "CronJob") {
    throw new Error("仅 CronJob 服务支持启用或禁用操作");
  }

  const { batch } = getKubernetesApplicationClients();
  const cronJob = await batch.readNamespacedCronJob({
    name: service.name,
    namespace,
  });

  await batch.replaceNamespacedCronJob({
    body: setCronJobSuspendBody(cronJob, suspended),
    name: service.name,
    namespace,
  });
}
