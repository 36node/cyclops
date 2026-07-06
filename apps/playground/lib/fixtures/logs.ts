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
    'GET /api/v1/items?page=2 200 19ms {"count":42}',
    "Background sync finished in 3.2s (synced=128, skipped=4)",
    'GET /health 200 1ms {"status":"ok"}',
  ];
  return messages.map((message, index) => {
    const timestamp = new Date(base + index * 17_000).toISOString();
    return `${timestamp} ${message}`;
  });
}
