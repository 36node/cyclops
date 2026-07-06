/**
 * 演练场本地类型定义。
 *
 * 刻意不从 @repo/services 导入，保证演练场无任何后端依赖；
 * 字段与 admin 应用使用的服务类型保持形状一致，便于设计稿代码迁移。
 */

export type Project = {
  name: string;
  type: string;
  repoCount: number;
  createdAt: string;
};

export type Repo = {
  name: string;
  tags: string[];
  updatedAt: string;
};

export type Tag = {
  name: string;
  digest: string;
  updatedAt: string;
  refCount: number;
};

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

export type ApplicationInstance = {
  name: string;
  status: ApplicationServiceInstanceStatus;
};

export type ApplicationService = {
  name: string;
  type: string;
  status: ApplicationServiceStatus;
  image: string | null;
  isDeployed: boolean;
  createdAt: string | null;
  instances: ApplicationInstance[];
};

export type ApplicationDetail = {
  id: string;
  name: string;
  isDeployed: boolean;
  services: ApplicationService[];
};

export type ApplicationVariableField = {
  key: string;
  label: string;
  defaultValue: string;
  currentValue: string;
};

export type ApplicationConfig = {
  id: string;
  name: string;
  namespace: string;
  playbook: {
    image: string;
    inventory: string;
    site: string;
    tag: string;
  };
  services: { name: string; type: string }[];
};
