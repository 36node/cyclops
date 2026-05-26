import type {
  V1Container,
  V1CronJob,
  V1Deployment,
  V1Job,
  V1ObjectMeta,
  V1OwnerReference,
  V1Pod,
  V1StatefulSet,
} from "@kubernetes/client-node";

import {
  getKubernetesApplicationClients,
  isKubernetesNotFoundError,
} from "./client";
import type {
  KubernetesApplicationPod,
  KubernetesApplicationPodStatus,
  KubernetesApplicationService,
  KubernetesApplicationServiceRef,
} from "./types";

const VERSION_KEYS = ["app.kubernetes.io/version", "version"] as const;
const ERROR_WAITING_REASONS = new Set([
  "CrashLoopBackOff",
  "ErrImagePull",
  "ImagePullBackOff",
  "InvalidImageName",
  "CreateContainerConfigError",
  "CreateContainerError",
  "RunContainerError",
]);

export type KubernetesNamespacePhase = "ACTIVE" | "TERMINATING" | "NOT_FOUND";

function metadataDate(metadata: V1ObjectMeta | undefined) {
  return metadata?.creationTimestamp ?? null;
}

function firstContainerImage(containers: V1Container[] | undefined) {
  return containers?.[0]?.image ?? null;
}

function imageTag(image: string | null) {
  if (!image) {
    return null;
  }

  const lastSegment = image.split("/").at(-1);
  const tag = lastSegment?.includes(":") ? lastSegment.split(":").at(-1) : null;
  return tag && tag !== "latest" ? tag : (tag ?? null);
}

function metadataVersion(
  metadata: V1ObjectMeta | undefined,
  image: string | null
) {
  for (const key of VERSION_KEYS) {
    const value = metadata?.labels?.[key] ?? metadata?.annotations?.[key];
    if (value) {
      return value;
    }
  }

  return imageTag(image);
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

function podReady(pod: V1Pod) {
  return Boolean(
    pod.status?.conditions?.some(
      (condition) => condition.type === "Ready" && condition.status === "True"
    )
  );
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

function podDeleting(pod: V1Pod) {
  return Boolean(pod.metadata?.deletionTimestamp);
}

function podStatus(pod: V1Pod): KubernetesApplicationPodStatus {
  if (podDeleting(pod)) {
    return "Terminating";
  }

  const waitingReason = podWaitingReason(pod);
  if (waitingReason && ERROR_WAITING_REASONS.has(waitingReason)) {
    return "Error";
  }
  if (waitingReason) {
    return "Warning";
  }

  const terminatedReason = podTerminatedReason(pod);
  if (terminatedReason === "Completed") {
    return "Completed";
  }
  if (terminatedReason === "Error") {
    return "Error";
  }

  if (pod.status?.phase === "Succeeded") {
    return "Completed";
  }
  if (pod.status?.phase === "Failed") {
    return "Error";
  }
  if (podReady(pod)) {
    return "Running";
  }

  return "Warning";
}

function toKubernetesApplicationPod(
  pod: V1Pod
): KubernetesApplicationPod | null {
  const name = pod.metadata?.name;
  if (!name) {
    return null;
  }
  return {
    name,
    ready: podReady(pod),
    status: podStatus(pod),
  };
}

function isKubernetesApplicationPod(
  pod: KubernetesApplicationPod | null
): pod is KubernetesApplicationPod {
  return pod !== null;
}

async function listPodsBySelector(
  namespace: string,
  selector: string | undefined
) {
  if (!selector) {
    return [];
  }

  const { core } = getKubernetesApplicationClients();
  const pods = await core.listNamespacedPod({
    labelSelector: selector,
    namespace,
  });

  return pods.items
    .map(toKubernetesApplicationPod)
    .filter(isKubernetesApplicationPod);
}

function ownerReferences(metadata: V1ObjectMeta | undefined) {
  return metadata?.ownerReferences ?? [];
}

function isOwnedBy(
  metadata: V1ObjectMeta | undefined,
  owner: { kind: string; name: string; uid?: string }
) {
  return ownerReferences(metadata).some((reference: V1OwnerReference) => {
    if (reference.kind !== owner.kind || reference.name !== owner.name) {
      return false;
    }
    return owner.uid ? reference.uid === owner.uid : true;
  });
}

function jobTimestamp(job: V1Job) {
  return (
    job.status?.startTime?.getTime() ??
    job.metadata?.creationTimestamp?.getTime() ??
    0
  );
}

function jobConditionIsTrue(job: V1Job, type: "Complete" | "Failed") {
  return job.status?.conditions?.some(
    (condition) => condition.type === type && condition.status === "True"
  );
}

type CronJobPodsResult = {
  lastJobStatus?: KubernetesApplicationPodStatus;
  pods: KubernetesApplicationPod[];
};

function jobToPodStatus(
  job: V1Job
): KubernetesApplicationPodStatus | undefined {
  if (jobConditionIsTrue(job, "Failed") || (job.status?.failed ?? 0) > 0) {
    return "Error";
  }
  if (jobConditionIsTrue(job, "Complete") || (job.status?.succeeded ?? 0) > 0) {
    return "Completed";
  }
  return;
}

function jobToKubernetesApplicationPod(
  job: V1Job,
  status: KubernetesApplicationPodStatus
): KubernetesApplicationPod {
  return {
    name: job.metadata?.name ?? "",
    ready: status === "Running",
    status,
  };
}

function isPodOwnedByJob(pod: V1Pod, job: V1Job) {
  const jobName = job.metadata?.name;
  if (!jobName) {
    return false;
  }
  return ownerReferences(pod.metadata).some(
    (reference) =>
      reference.kind === "Job" &&
      reference.name === jobName &&
      (!reference.uid || reference.uid === job.metadata?.uid)
  );
}

function isPodOwnedByAnyJob(pod: V1Pod, jobs: V1Job[]) {
  return jobs.some((job) => isPodOwnedByJob(pod, job));
}

async function listCronJobPods(
  namespace: string,
  cronJob: V1CronJob
): Promise<CronJobPodsResult> {
  const cronJobName = cronJob.metadata?.name;
  if (!cronJobName) {
    return { pods: [] };
  }

  const { batch, core } = getKubernetesApplicationClients();
  const jobs = await batch.listNamespacedJob({ namespace });
  const cronJobJobs = jobs.items
    .filter((job) =>
      isOwnedBy(job.metadata, {
        kind: "CronJob",
        name: cronJobName,
        uid: cronJob.metadata?.uid,
      })
    )
    .sort((left, right) => jobTimestamp(right) - jobTimestamp(left));

  if (cronJobJobs.length === 0) {
    return { pods: [] };
  }

  const latestJob = cronJobJobs[0];
  const latestJobStatus = jobToPodStatus(latestJob);
  const pods = await core.listNamespacedPod({
    namespace,
  });
  const jobPods = pods.items
    .filter((pod) => isPodOwnedByAnyJob(pod, cronJobJobs))
    .map(toKubernetesApplicationPod)
    .filter(isKubernetesApplicationPod);

  if (
    latestJobStatus &&
    !pods.items.some((pod) => isPodOwnedByJob(pod, latestJob))
  ) {
    return {
      lastJobStatus: latestJobStatus,
      pods: [
        jobToKubernetesApplicationPod(latestJob, latestJobStatus),
        ...jobPods,
      ],
    };
  }

  return {
    lastJobStatus: latestJobStatus,
    pods: jobPods,
  };
}

function deploymentToService(
  deployment: V1Deployment,
  pods: KubernetesApplicationPod[]
): KubernetesApplicationService {
  const image = firstContainerImage(deployment.spec?.template.spec?.containers);

  return {
    createdAt: metadataDate(deployment.metadata),
    image,
    name: deployment.metadata?.name ?? "",
    pods,
    rawStatus: {
      availableReplicas: deployment.status?.availableReplicas,
      readyReplicas: deployment.status?.readyReplicas,
      replicas: deployment.spec?.replicas,
    },
    type: "Deployment",
    version: metadataVersion(deployment.metadata, image),
  };
}

function statefulSetToService(
  statefulSet: V1StatefulSet,
  pods: KubernetesApplicationPod[]
): KubernetesApplicationService {
  const image = firstContainerImage(
    statefulSet.spec?.template.spec?.containers
  );

  return {
    createdAt: metadataDate(statefulSet.metadata),
    image,
    name: statefulSet.metadata?.name ?? "",
    pods,
    rawStatus: {
      readyReplicas: statefulSet.status?.readyReplicas,
      replicas: statefulSet.spec?.replicas,
    },
    type: "StatefulSet",
    version: metadataVersion(statefulSet.metadata, image),
  };
}

function cronJobToService(
  cronJob: V1CronJob,
  { lastJobStatus, pods }: CronJobPodsResult
): KubernetesApplicationService {
  const image = firstContainerImage(
    cronJob.spec?.jobTemplate.spec?.template.spec?.containers
  );

  return {
    createdAt: metadataDate(cronJob.metadata),
    image,
    name: cronJob.metadata?.name ?? "",
    pods,
    rawStatus: {
      active: cronJob.status?.active?.length,
      lastJobStatus,
      suspended: cronJob.spec?.suspend,
    },
    type: "CronJob",
    version: metadataVersion(cronJob.metadata, image),
  };
}

async function readDeployment(
  namespace: string,
  name: string
): Promise<KubernetesApplicationService | null> {
  const { apps } = getKubernetesApplicationClients();
  try {
    const deployment = await apps.readNamespacedDeployment({ name, namespace });
    const pods = await listPodsBySelector(
      namespace,
      labelSelector(deployment.spec?.selector?.matchLabels)
    );
    return deploymentToService(deployment, pods);
  } catch (error) {
    if (isKubernetesNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}

async function readStatefulSet(
  namespace: string,
  name: string
): Promise<KubernetesApplicationService | null> {
  const { apps } = getKubernetesApplicationClients();
  try {
    const statefulSet = await apps.readNamespacedStatefulSet({
      name,
      namespace,
    });
    const pods = await listPodsBySelector(
      namespace,
      labelSelector(statefulSet.spec?.selector?.matchLabels)
    );
    return statefulSetToService(statefulSet, pods);
  } catch (error) {
    if (isKubernetesNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}

async function readCronJob(
  namespace: string,
  name: string
): Promise<KubernetesApplicationService | null> {
  const { batch } = getKubernetesApplicationClients();
  try {
    const cronJob = await batch.readNamespacedCronJob({ name, namespace });
    const podsResult = await listCronJobPods(namespace, cronJob);
    return cronJobToService(cronJob, podsResult);
  } catch (error) {
    if (isKubernetesNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}

export async function getNamespacePhase(
  namespace: string
): Promise<KubernetesNamespacePhase> {
  const { core } = getKubernetesApplicationClients();
  try {
    const result = await core.readNamespace({ name: namespace });
    if (
      result.metadata?.deletionTimestamp ||
      result.status?.phase === "Terminating"
    ) {
      return "TERMINATING";
    }
    return "ACTIVE";
  } catch (error) {
    if (isKubernetesNotFoundError(error)) {
      return "NOT_FOUND";
    }
    throw error;
  }
}

export async function namespaceExists(namespace: string) {
  return (await getNamespacePhase(namespace)) !== "NOT_FOUND";
}

export function getApplicationServiceStatus({
  namespace,
  service,
}: {
  namespace: string;
  service: KubernetesApplicationServiceRef;
}): Promise<KubernetesApplicationService | null> {
  if (service.type === "Deployment") {
    return readDeployment(namespace, service.name);
  }
  if (service.type === "StatefulSet") {
    return readStatefulSet(namespace, service.name);
  }
  return readCronJob(namespace, service.name);
}
