import { ContainerProjectType } from "@repo/services/container";

/** 项目类型标签 */
export const projectTypeOptions = [
  {
    label: "Project",
    value: ContainerProjectType.PROJECT,
  },
  {
    label: "Proxy Cache",
    value: ContainerProjectType.PROXY_CACHE,
  },
];
