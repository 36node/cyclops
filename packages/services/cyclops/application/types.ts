import type { KubernetesApplicationServiceType } from "../../kubernetes";

export type ApplicationServiceConfig = {
  name: string;
  type: KubernetesApplicationServiceType;
};

export type ApplicationConfig = {
  name: string;
  namespace: string;
  services: ApplicationServiceConfig[];
  site: string;
};

export type ApplicationDeployStatus = "DEPLOYED" | "UNDEPLOYED";

export type ApplicationServiceStatus =
  | "PENDING"
  | "RUNNING"
  | "TERMINATING"
  | "STOPPED"
  | "DISABLED"
  | "ERROR";

export type ApplicationServiceInstanceStatus =
  | "Warning"
  | "Running"
  | "Terminating"
  | "CrashLoopBackOff"
  | "Error"
  | "Completed";

export type ApplicationServiceInstance = {
  name: string;
  status: ApplicationServiceInstanceStatus;
};

export type ApplicationService = {
  createdAt: Date | null;
  image: string | null;
  instances: ApplicationServiceInstance[];
  isDeployed: boolean;
  name: string;
  status: ApplicationServiceStatus;
  type: KubernetesApplicationServiceType;
  version: string | null;
};

export type ApplicationDetail = {
  deployStatus: ApplicationDeployStatus;
  isDeployed: boolean;
  name: string;
  namespace: string;
  services: ApplicationService[];
  site: string;
};
