import type {
  ApplicationConfig,
  ApplicationDetail,
  ApplicationVariableField,
} from "./types";

const TARGET_CLUSTER = "production";

export const applications: ApplicationDetail[] = [
  {
    id: "sample-app",
    name: "sample-app",
    isDeployed: true,
    services: [
      {
        name: "web",
        type: "Deployment",
        status: "RUNNING",
        image: "harbor.example.com/sample-app/web:1.4.2",
        isDeployed: true,
        createdAt: "2026-06-30T08:00:00.000Z",
        instances: [
          { name: "web-6f7d9c54b8-p2xkq", status: "Running" },
          { name: "web-6f7d9c54b8-zv48m", status: "Running" },
        ],
      },
      {
        name: "worker",
        type: "Deployment",
        status: "RUNNING",
        image: "harbor.example.com/sample-app/worker:1.4.2",
        isDeployed: true,
        createdAt: "2026-06-30T08:00:00.000Z",
        instances: [{ name: "worker-5b6c8dfd77-krtq2", status: "Warning" }],
      },
      {
        name: "sync-cronjob",
        type: "CronJob",
        status: "RUNNING",
        image: "harbor.example.com/sample-app/migrate:1.4.0",
        isDeployed: true,
        createdAt: "2026-06-30T08:00:00.000Z",
        instances: [
          { name: "sync-cronjob-29123456-b7wns", status: "Completed" },
        ],
      },
    ],
  },
  {
    id: "legacy-app",
    name: "legacy-app",
    isDeployed: true,
    services: [
      {
        name: "api",
        type: "Deployment",
        status: "ERROR",
        image: "harbor.example.com/legacy-app/api:2.11.0",
        isDeployed: true,
        createdAt: "2026-03-15T04:20:00.000Z",
        instances: [{ name: "api-7c9f6b5d44-x6jlp", status: "Error" }],
      },
      {
        name: "gateway",
        type: "Deployment",
        status: "RUNNING",
        image: "harbor.example.com/legacy-app/gateway:2.9.0",
        isDeployed: true,
        createdAt: "2026-03-15T04:20:00.000Z",
        instances: [{ name: "gateway-58d7f9c6b-mw2rt", status: "Running" }],
      },
    ],
  },
  {
    id: "new-app",
    name: "new-app",
    isDeployed: false,
    services: [
      {
        name: "web",
        type: "Deployment",
        status: "PENDING",
        image: null,
        isDeployed: false,
        createdAt: null,
        instances: [],
      },
    ],
  },
];

export function getApplication(appId: string): ApplicationDetail | undefined {
  return applications.find((application) => application.id === appId);
}

export function getApplicationConfig(
  appId: string
): ApplicationConfig | undefined {
  return applicationConfigs.find((application) => application.id === appId);
}

export const variablesByApp: Record<string, ApplicationVariableField[]> = {
  "sample-app": [
    {
      key: "web_replicas",
      label: "Web 副本数",
      defaultValue: "2",
      currentValue: "2",
    },
    {
      key: "worker_replicas",
      label: "Worker 副本数",
      defaultValue: "1",
      currentValue: "1",
    },
    {
      key: "cronjob_schedule",
      label: "定时任务表达式",
      defaultValue: "*/10 * * * *",
      currentValue: "*/5 * * * *",
    },
    {
      key: "log_level",
      label: "日志级别",
      defaultValue: "info",
      currentValue: "debug",
    },
  ],
  "legacy-app": [
    {
      key: "api_replicas",
      label: "API 副本数",
      defaultValue: "1",
      currentValue: "1",
    },
    {
      key: "upstream_timeout_ms",
      label: "上游超时（毫秒）",
      defaultValue: "5000",
      currentValue: "8000",
    },
  ],
  "new-app": [
    {
      key: "web_replicas",
      label: "Web 副本数",
      defaultValue: "1",
      currentValue: "1",
    },
    {
      key: "domain",
      label: "访问域名",
      defaultValue: "new-app.example.com",
      currentValue: "new-app.example.com",
    },
  ],
};

export function getApplicationVariables(
  appId: string
): ApplicationVariableField[] {
  return variablesByApp[appId] ?? [];
}

export const applicationConfigs: ApplicationConfig[] = [
  {
    id: "sample-app",
    name: "sample-app",
    namespace: "sample-app",
    playbook: {
      image: "harbor.example.com/cyclops/runner",
      inventory: TARGET_CLUSTER,
      site: "sites/sample-app",
      tag: "0.9.1",
    },
    services: [
      { name: "web", type: "Deployment" },
      { name: "worker", type: "Deployment" },
      { name: "sync-cronjob", type: "CronJob" },
    ],
  },
  {
    id: "legacy-app",
    name: "legacy-app",
    namespace: "legacy",
    playbook: {
      image: "harbor.example.com/cyclops/runner",
      inventory: TARGET_CLUSTER,
      site: "sites/legacy-app",
      tag: "0.8.7",
    },
    services: [
      { name: "api", type: "Deployment" },
      { name: "gateway", type: "Deployment" },
    ],
  },
  {
    id: "new-app",
    name: "new-app",
    namespace: "new-app",
    playbook: {
      image: "harbor.example.com/cyclops/runner",
      inventory: TARGET_CLUSTER,
      site: "sites/new-app",
      tag: "0.9.1",
    },
    services: [{ name: "web", type: "Deployment" }],
  },
];
