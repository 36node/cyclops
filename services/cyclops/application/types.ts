import type { KubernetesApplicationServiceType } from "@repo/kubernetes";

import type { TaskStatus } from "../db";

export type ApplicationServiceConfig = {
  name: string;
  type: KubernetesApplicationServiceType;
};

export type ApplicationPlaybookConfig = {
  externalHelmChart?: ApplicationExternalHelmChartConfig;
  extraVars?: Record<string, ApplicationExtraVarConfig>;
  image: string;
  inventory: string;
  site: string;
  tag: string;
};

export type ApplicationExternalHelmChartConfig = {
  registry: string;
};

export type ApplicationExtraVarInputConfig = {
  type: string;
  [key: string]: unknown;
};

export type ApplicationExtraVarConfig = {
  default: string;
  input?: ApplicationExtraVarInputConfig;
  label?: string;
  overridable: boolean;
};

export type ApplicationConfig = {
  id: string;
  name: string;
  namespace: string;
  playbook: ApplicationPlaybookConfig;
  services: ApplicationServiceConfig[];
};

export type ListApplicationsFilter = {
  id?: string;
  namespace?: string;
};

export type ListApplicationsInput = {
  filter?: ListApplicationsFilter;
};

export type ApplicationConfigOperator = {
  id: string;
  name: string;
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

export type ApplicationOperationLogTaskSummary = ApplicationDeployTaskSummary;

export type ApplicationOperationLogTasks = Record<
  ApplicationPlaybookAction,
  ApplicationOperationLogTaskSummary | null
>;

export type ApplicationVariableField = {
  currentValue: string;
  defaultValue: string;
  input?: ApplicationExtraVarInputConfig;
  key: string;
  label: string;
  overridable: boolean;
};

export type ApplicationVariablesDetail = {
  applicationName: string;
  id: string;
  site: string;
  variables: ApplicationVariableField[];
};

export type ApplicationVariableOverrides = Record<string, string | undefined>;

export type ApplicationDetail = {
  deployStatus: ApplicationDeployStatus;
  deployTask?: ApplicationDeployTaskSummary;
  id: string;
  isDeployed: boolean;
  name: string;
  namespace: string;
  services: ApplicationService[];
  site: string;
};
