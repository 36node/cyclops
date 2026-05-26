export type KubernetesApplicationServiceType =
  | "Deployment"
  | "StatefulSet"
  | "CronJob";

export type KubernetesApplicationServiceRef = {
  name: string;
  type: KubernetesApplicationServiceType;
};

export type KubernetesApplicationPod = {
  name: string;
  ready: boolean;
  status: KubernetesApplicationPodStatus;
};

export type KubernetesApplicationPodStatus =
  | "Warning"
  | "Running"
  | "Terminating"
  | "Error"
  | "Completed";

export type KubernetesApplicationService = {
  createdAt: Date | null;
  image: string | null;
  name: string;
  pods: KubernetesApplicationPod[];
  rawStatus: {
    active?: number;
    availableReplicas?: number;
    lastJobStatus?: KubernetesApplicationPodStatus;
    readyReplicas?: number;
    replicas?: number;
    suspended?: boolean;
  };
  type: KubernetesApplicationServiceType;
  version: string | null;
};
