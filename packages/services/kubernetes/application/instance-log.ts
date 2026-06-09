import {
  getKubernetesApplicationClients,
  isKubernetesNotFoundError,
} from "./client";

export type ResolveInstanceLogAppNameInput = {
  namespace: string;
  podName: string;
};

export async function resolveInstanceLogAppName({
  namespace,
  podName,
}: ResolveInstanceLogAppNameInput): Promise<string | null> {
  const { core } = getKubernetesApplicationClients();
  try {
    const pod = await core.readNamespacedPod({ name: podName, namespace });
    return (
      pod.metadata?.labels?.["app.kubernetes.io/name"] ||
      pod.spec?.containers?.[0]?.name ||
      null
    );
  } catch (error) {
    if (isKubernetesNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}
