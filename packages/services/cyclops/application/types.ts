import type { KubernetesApplicationServiceType } from "../../kubernetes";
import type { TaskStatus } from "../db";

export type ApplicationServiceConfig = {
  name: string;
  type: KubernetesApplicationServiceType;
};

export type ApplicationPlaybookConfig = {
  extraVars?: Record<string, string>;
  image: string;
  tag: string;
};

export type ApplicationConfig = {
  name: string;
  namespace: string;
  playbook: ApplicationPlaybookConfig;
  services: ApplicationServiceConfig[];
  site: string;
};

export type ApplicationDeployStatus = "DEPLOYED" | "TERMINATING" | "UNDEPLOYED";

export type ApplicationPlaybookAction = "deploy" | "uninstall";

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

export type ApplicationDeployTaskSummary = {
  action: ApplicationPlaybookAction;
  id: string;
  status: TaskStatus;
  updatedAt: string;
};

export type ApplicationDetail = {
  deployStatus: ApplicationDeployStatus;
  deployTask?: ApplicationDeployTaskSummary;
  isDeployed: boolean;
  name: string;
  namespace: string;
  services: ApplicationService[];
  site: string;
};
