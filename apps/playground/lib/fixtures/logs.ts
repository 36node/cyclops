import type { ApplicationInstance, ApplicationService } from "./types";

/** 模拟 ansible 部署任务日志，用于部署日志弹窗的"流式"播放 */
export const deployLogLines: string[] = [
  "PLAY [Deploy application] ******************************************************",
  "",
  "TASK [Gathering Facts] *********************************************************",
  "ok: [node-1]",
  "",
  "TASK [common : Ensure namespace exists] ****************************************",
  "ok: [node-1]",
  "",
  "TASK [app : Render helm values] ************************************************",
  "changed: [node-1]",
  "",
  "TASK [app : Apply kubernetes manifests] ****************************************",
  "changed: [node-1]",
  "",
  "TASK [app : Wait for rollout to finish] ****************************************",
  'ok: [node-1] => (item=deployment/web) => {"msg": "deployment \\"web\\" successfully rolled out"}',
  'ok: [node-1] => (item=deployment/worker) => {"msg": "deployment \\"worker\\" successfully rolled out"}',
  "",
  "PLAY RECAP *********************************************************************",
  "node-1                     : ok=5    changed=2    unreachable=0    failed=0",
];

/** 模拟部署失败的任务日志，用于展示历史失败记录 */
export const deployErrorLogLines: string[] = [
  "PLAY [Deploy application] ******************************************************",
  "",
  "TASK [Gathering Facts] *********************************************************",
  "ok: [node-1]",
  "",
  "TASK [common : Ensure namespace exists] ****************************************",
  "ok: [node-1]",
  "",
  "TASK [app : Render helm values] ************************************************",
  "changed: [node-1]",
  "",
  "TASK [app : Apply kubernetes manifests] ****************************************",
  "changed: [node-1]",
  "",
  "TASK [app : Wait for rollout to finish] ****************************************",
  "FAILED - RETRYING: [node-1]: Wait for rollout to finish (3 retries left).",
  "FAILED - RETRYING: [node-1]: Wait for rollout to finish (2 retries left).",
  "FAILED - RETRYING: [node-1]: Wait for rollout to finish (1 retries left).",
  'fatal: [node-1]: FAILED! => {"msg": "error: deployment \\"api\\" exceeded its progress deadline: back-off pulling image \\"harbor.example.com/legacy-app/api:2.11.0\\""}',
  "",
  "PLAY RECAP *********************************************************************",
  "node-1                     : ok=4    changed=2    unreachable=0    failed=1",
];

/** 模拟卸载失败的任务日志，用于展示历史失败记录 */
export const uninstallErrorLogLines: string[] = [
  "PLAY [Uninstall application] ***************************************************",
  "",
  "TASK [Gathering Facts] *********************************************************",
  "ok: [node-1]",
  "",
  "TASK [app : Delete kubernetes resources] ***************************************",
  "changed: [node-1]",
  "",
  "TASK [app : Wait for pods to terminate] ****************************************",
  "FAILED - RETRYING: [node-1]: Wait for pods to terminate (3 retries left).",
  "FAILED - RETRYING: [node-1]: Wait for pods to terminate (2 retries left).",
  "FAILED - RETRYING: [node-1]: Wait for pods to terminate (1 retries left).",
  'fatal: [node-1]: FAILED! => {"msg": "timed out waiting for pods to terminate: pod \\"api-7c9f6b5d44-x6jlp\\" stuck in Terminating (finalizer example.com/protect not removed)"}',
  "",
  "PLAY RECAP *********************************************************************",
  "node-1                     : ok=2    changed=1    unreachable=0    failed=1",
];

/** 模拟镜像推送任务日志（docker load -> tag -> login -> push），用于推送镜像弹窗的"流式"播放 */
export function buildPushImageLogLines(options: {
  projectName: string;
  imageName: string;
  tag: string;
  fileName: string;
}): string[] {
  const { projectName, imageName, tag, fileName } = options;
  const target = `harbor.example.com/${projectName}/${imageName}:${tag}`;
  const repository = `harbor.example.com/${projectName}/${imageName}`;
  return [
    `Task accepted: type=CONTAINER_IMAGE_PUSH file=${fileName}`,
    `$ docker load -i /var/lib/cyclops/shared/${fileName}`,
    "7cd52847ad77: Loading layer [==================================================>]  3.584MB/3.584MB",
    "e2eb06d8af82: Loading layer [==================================================>]  5.632MB/5.632MB",
    "1b1312f842d8: Loading layer [==================================================>]  62.34MB/62.34MB",
    "f4f00eaedec7: Loading layer [==================================================>]  2.048kB/2.048kB",
    `Loaded image: ${imageName}:${tag}`,
    "",
    `$ docker tag ${imageName}:${tag} ${target}`,
    "",
    "$ docker login harbor.example.com",
    "WARNING! Your password will be stored unencrypted in /home/runner/.docker/config.json.",
    "Login Succeeded",
    "",
    `$ docker push ${target}`,
    `The push refers to repository [${repository}]`,
    "f4f00eaedec7: Preparing",
    "1b1312f842d8: Preparing",
    "e2eb06d8af82: Preparing",
    "7cd52847ad77: Preparing",
    "7cd52847ad77: Layer already exists",
    "e2eb06d8af82: Pushing [==========>                                        ]  1.126MB/5.632MB",
    "e2eb06d8af82: Pushing [==================================================>]  5.632MB/5.632MB",
    "e2eb06d8af82: Pushed",
    "f4f00eaedec7: Pushed",
    "1b1312f842d8: Pushing [=========>                                         ]  12.06MB/62.34MB",
    "1b1312f842d8: Pushing [========================>                          ]  30.72MB/62.34MB",
    "1b1312f842d8: Pushing [=========================================>         ]  51.38MB/62.34MB",
    "1b1312f842d8: Pushing [==================================================>]  62.34MB/62.34MB",
    "1b1312f842d8: Pushed",
    `${tag}: digest: sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08 size: 1786`,
    "",
    `Removing local archive /var/lib/cyclops/shared/${fileName}`,
    `Untagged: ${target}`,
    "Deleted: sha256:8f31c2ab9e0d4c1b7f52847ad77e2eb06d8af821b1312f842d8f4f00eaedec7a",
    "Cleaning up untagged artifacts in harbor project...",
    `Image push completed: ${target}`,
  ];
}

/** 模拟卸载任务日志 */
export const uninstallLogLines: string[] = [
  "PLAY [Uninstall application] ***************************************************",
  "",
  "TASK [Gathering Facts] *********************************************************",
  "ok: [node-1]",
  "",
  "TASK [app : Delete kubernetes resources] ***************************************",
  "changed: [node-1]",
  "",
  "TASK [app : Wait for pods to terminate] ****************************************",
  "ok: [node-1]",
  "",
  "PLAY RECAP *********************************************************************",
  "node-1                     : ok=3    changed=1    unreachable=0    failed=0",
];

/** 模拟 kubectl describe pod 输出 */
export function buildInstanceDescribe(options: {
  appId: string;
  serviceName: string;
  instanceName: string;
}): string {
  const { appId, serviceName, instanceName } = options;
  return `Name:             ${instanceName}
Namespace:        ${appId}
Priority:         0
Service Account:  default
Node:             node-1/10.0.0.11
Start Time:       Mon, 29 Jun 2026 16:02:11 +0800
Labels:           app=${serviceName}
                  app.kubernetes.io/instance=${appId}
Annotations:      kubectl.kubernetes.io/restartedAt: 2026-06-29T16:02:03+08:00
Status:           Running
IP:               10.42.1.87
Controlled By:    ReplicaSet/${serviceName}-6f7d9c54b8
Containers:
  ${serviceName}:
    Container ID:   containerd://8f31c2ab9e0d
    Image:          harbor.example.com/${appId}/${serviceName}:1.4.2
    Image ID:       harbor.example.com/${appId}/${serviceName}@sha256:9f86d081884c
    Port:           8080/TCP
    State:          Running
      Started:      Mon, 29 Jun 2026 16:02:14 +0800
    Ready:          True
    Restart Count:  0
    Limits:
      cpu:     500m
      memory:  512Mi
    Requests:
      cpu:     100m
      memory:  128Mi
    Environment Variables from:
      ${serviceName}-env  ConfigMap  Optional: false
Conditions:
  Type              Status
  Initialized       True
  Ready             True
  ContainersReady   True
  PodScheduled      True
Volumes:
  kube-api-access:
    Type:                    Projected
    TokenExpirationSeconds:  3607
QoS Class:                   Burstable
Events:
  Type    Reason     Age   From               Message
  ----    ------     ----  ----               -------
  Normal  Scheduled  6d    default-scheduler  Successfully assigned ${appId}/${instanceName} to node-1
  Normal  Pulled     6d    kubelet            Container image already present on machine
  Normal  Created    6d    kubelet            Created container ${serviceName}
  Normal  Started    6d    kubelet            Started container ${serviceName}`;
}

function formatWorkloadKind(type: string): string {
  const normalized = type.toLowerCase();
  if (normalized === "statefulset") {
    return "StatefulSet";
  }
  if (normalized === "cronjob") {
    return "CronJob";
  }
  return "Deployment";
}

function formatWorkloadName(kind: string): string {
  return kind === "StatefulSet" ? "statefulset" : kind.toLowerCase();
}

function formatServiceCondition(service: ApplicationService): string {
  if (service.status === "ERROR") {
    return `  Type           Status  Reason
  ----           ------  ------
  Available      False   MinimumReplicasUnavailable
  Progressing    False   ProgressDeadlineExceeded`;
  }
  if (service.status === "PENDING") {
    return `  Type           Status  Reason
  ----           ------  ------
  Available      False   MinimumReplicasUnavailable
  Progressing    True    NewReplicaSetCreated`;
  }
  return `  Type           Status  Reason
  ----           ------  ------
  Available      True    MinimumReplicasAvailable
  Progressing    True    NewReplicaSetAvailable`;
}

/** 模拟 kubectl describe deployment/statefulset 输出 */
export function buildServiceDescribe(options: {
  appId: string;
  service: ApplicationService;
  namespace?: string;
}): string {
  const { appId, namespace = appId, service } = options;
  const kind = formatWorkloadKind(service.type);
  const workloadName = formatWorkloadName(kind);
  const replicas = service.instances.length;
  const availableReplicas = service.instances.filter(
    (instance) =>
      instance.status === "Running" || instance.status === "Completed"
  ).length;
  const image =
    service.image ?? `harbor.example.com/${appId}/${service.name}:pending`;

  return `Name:                   ${service.name}
Namespace:              ${namespace}
CreationTimestamp:      ${service.createdAt ?? "<pending>"}
Labels:                 app=${service.name}
                        app.kubernetes.io/instance=${appId}
Selector:               app=${service.name}
Type:                   ${kind}
Replicas:               ${replicas} desired | ${replicas} updated | ${availableReplicas} available | ${replicas - availableReplicas} unavailable
StrategyType:           RollingUpdate
MinReadySeconds:        0
RollingUpdateStrategy:  25% max unavailable, 25% max surge
Pod Template:
  Labels:           app=${service.name}
                    app.kubernetes.io/instance=${appId}
  Service Account:  default
  Containers:
   ${service.name}:
    Image:          ${image}
    Port:           8080/TCP
    Limits:
      cpu:     500m
      memory:  512Mi
    Requests:
      cpu:     100m
      memory:  128Mi
    Environment Variables from:
      ${service.name}-env  ConfigMap  Optional: false
  Volumes:
   kube-api-access:
    Type:                    Projected
    TokenExpirationSeconds:  3607
Conditions:
${formatServiceCondition(service)}
Events:
  Type    Reason             Age   From                   Message
  ----    ------             ----  ----                   -------
  Normal  ScalingReplicaSet  6d    ${workloadName}-controller  Scaled up replica set ${service.name}-6f7d9c54b8 to ${replicas}
  Normal  SuccessfulCreate   6d    ${workloadName}-controller  Created pod: ${service.instances[0]?.name ?? `${service.name}-pending`}`;
}

/** 模拟容器运行日志 */
export function buildInstanceLogs(options: {
  serviceName: string;
  instanceName: string;
}): string[] {
  const { serviceName, instanceName } = options;
  const base = new Date("2026-07-06T01:20:00.000Z").getTime();
  const messages = [
    `Starting ${serviceName} (instance=${instanceName})`,
    "Loaded configuration from /etc/app/config.yaml",
    "Connected to postgres at db:5432 (pool=10)",
    "Connected to redis at redis:6379",
    "HTTP server listening on :8080",
    'GET /health 200 1ms {"status":"ok"}',
    'GET /api/v1/items?page=1 200 24ms {"count":42}',
    'POST /api/v1/items 201 38ms {"id":"itm_8f31c2"}',
    "WARN slow query detected: SELECT * FROM events (412ms)",
    'POST /api/v1/audit-events 202 57ms {"traceId":"trc_01j0q9gk7v7d6mfrd3tz8w9axp","tenantId":"sample-app","actor":"system:deployment-controller","request":{"method":"POST","path":"/api/v1/audit-events","query":"include=metadata,annotations,labels,rolloutStatus,containerStatuses,initContainerStatuses,managedFields","headers":{"x-cyclops-source":"playground","x-request-id":"req_9e02f6a9c2f64c74b1b7e8c45d0fb8aa"}},"result":"accepted"}',
    'GET /api/v1/items?page=2 200 19ms {"count":42}',
    "WARN upstream retry budget nearly exhausted: endpoint=https://legacy-api.internal.example.com/v1/synchronization/jobs/2026-07-06T01:20:00Z?includePayload=true&includeEvents=true&includeWarnings=true&continuationToken=eyJjdXJzb3IiOiJwbGF5Z3JvdW5kLWxvbmctbGluZS1zYW1wbGUiLCJwYWdlIjoyLCJzaGFyZCI6ImFwaS0wMSJ9 attempt=3 maxAttempts=4 elapsed=1842ms nextBackoff=250ms",
    "Background sync finished in 3.2s (synced=128, skipped=4)",
    "ERROR failed to publish deployment notification: AggregateError: publish webhook failed after 3 attempts; causes=[ConnectTimeoutError: connect ETIMEDOUT notifications.internal.example.com:443, ResponseError: 502 Bad Gateway from https://hooks.example.com/cyclops/deployments/sample-app/web, AbortError: request aborted after 5000ms while waiting for acknowledgement]",
    'GET /health 200 1ms {"status":"ok"}',
  ];
  return messages.map((message, index) => {
    const timestamp = new Date(base + index * 17_000).toISOString();
    return `${timestamp} ${message}`;
  });
}

/** 汇总服务下所有实例的模拟容器日志 */
export function buildServiceLogs(options: {
  serviceName: string;
  instances: ApplicationInstance[];
}): string[] {
  const { instances, serviceName } = options;

  if (instances.length === 0) {
    return [`No running instances found for service ${serviceName}.`];
  }

  const messages = [
    `Starting ${serviceName}`,
    "Loaded configuration from /etc/app/config.yaml",
    "Connected to postgres at db:5432 (pool=10)",
    "Connected to redis at redis:6379",
    "HTTP server listening on :8080",
    'GET /health 200 1ms {"status":"ok"}',
    'GET /api/v1/items?page=1 200 24ms {"count":42}',
    'POST /api/v1/items 201 38ms {"id":"itm_8f31c2"}',
    'POST /api/v1/audit-events 202 57ms {"traceId":"trc_01j0q9gk7v7d6mfrd3tz8w9axp","tenantId":"sample-app","actor":"system:deployment-controller","request":{"method":"POST","path":"/api/v1/audit-events","query":"include=metadata,annotations,labels,rolloutStatus,containerStatuses,initContainerStatuses,managedFields","headers":{"x-cyclops-source":"playground","x-request-id":"req_9e02f6a9c2f64c74b1b7e8c45d0fb8aa"}},"result":"accepted"}',
    "WARN slow query detected: SELECT * FROM events (412ms)",
    "WARN upstream retry budget nearly exhausted: endpoint=https://legacy-api.internal.example.com/v1/synchronization/jobs/2026-07-06T01:20:00Z?includePayload=true&includeEvents=true&includeWarnings=true&continuationToken=eyJjdXJzb3IiOiJwbGF5Z3JvdW5kLWxvbmctbGluZS1zYW1wbGUiLCJwYWdlIjoyLCJzaGFyZCI6ImFwaS0wMSJ9 attempt=3 maxAttempts=4 elapsed=1842ms nextBackoff=250ms",
    "Background sync finished in 3.2s (synced=128, skipped=4)",
    "ERROR failed to publish deployment notification: AggregateError: publish webhook failed after 3 attempts; causes=[ConnectTimeoutError: connect ETIMEDOUT notifications.internal.example.com:443, ResponseError: 502 Bad Gateway from https://hooks.example.com/cyclops/deployments/sample-app/web, AbortError: request aborted after 5000ms while waiting for acknowledgement]",
    'GET /health 200 1ms {"status":"ok"}',
  ];
  const base = new Date("2026-07-06T01:20:00.000Z").getTime();
  const linesPerPage = 60;
  const pageCount = 3;
  const totalLines = linesPerPage * pageCount;

  return Array.from({ length: totalLines }, (_, index) => {
    const timestamp = new Date(base + index * 17_000).toISOString();
    const message = messages[index % messages.length];
    return `${timestamp} ${message}`;
  });
}
