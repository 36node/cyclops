---
title: 应用实例详情 数据来源与字段映射
---

# 应用实例详情 数据来源与字段映射

本文档记录 admin `/applications/[appId]/services/[serviceName]/instances/[instanceName]` 详情页（部署 + 日志 两个 tab）的数据来源、客户端调用链与字段映射，供后续维护和运维协作参考。

## 1. 数据流与分层

```text
apps/admin
  └─ features/application/instance
       └─ @repo/services/cyclops/application/instance        ← facade 层
            ├─ @repo/services/kubernetes/application/...      ← K8s 视角
            │     ├─ pod-describe     → kubectl describe pod
            │     └─ service-status   → 解析实例归属（appId → namespace + service + pod）
            └─ @repo/services/loki/...                        ← 日志视角
                  ├─ listLabels         → /loki/api/v1/labels
                  ├─ listDetectedLabels → /loki/api/v1/detected_labels
                  └─ queryRange         → /loki/api/v1/query_range
```

facade 入口（[`packages/services/cyclops/application/instance.ts`](../../../../packages/services/cyclops/application/instance.ts)）：

| 函数 | 职责 |
| --- | --- |
| `resolveApplicationInstance` | `{appId, serviceName, instanceName}` → `{namespace, serviceName, podName}`，未找到时抛 `ApplicationInstanceNotFoundError` |
| `getApplicationInstanceDescribe` | 调 K8s 拼接 `kubectl describe pod` 文本，找不到实例时返回 `null` 触发 404 |
| `getApplicationInstanceLogs` | 探测 Loki hostname 能力，按可用维度查日志 |

## 2. 部署 Tab：Kubernetes API

实现：[`packages/services/kubernetes/application/pod-describe.ts`](../../../../packages/services/kubernetes/application/pod-describe.ts)

### 2.1 调用的 K8s 接口

| K8s API | client-node 方法 | 用途 |
| --- | --- | --- |
| `GET /api/v1/namespaces/{ns}/pods/{name}` | `CoreV1Api.readNamespacedPod` | 读 Pod spec + status + container statuses |
| `GET /api/v1/namespaces/{ns}/events` | `CoreV1Api.listNamespacedEvent` | 列 namespace 内事件，按 `involvedObject.name == podName` 客户端过滤 |

> 不依赖 `kubectl`，统一走 `@kubernetes/client-node`。kubeconfig 通过 `KUBERNETES_KUBECONFIG_PATH` 加载，默认值为 `data/kube_config.placeholder`；相对路径会按运行位置解析到应用内置数据目录。

### 2.2 字段映射（节选）

`pod-describe.ts` 拼接的文本严格对齐 `kubectl describe pod` 输出格式。下表列出最常见字段对应的 K8s API 来源：

| describe 行 | 来源字段 | 备注 |
| --- | --- | --- |
| `Name` | `pod.metadata.name` | — |
| `Namespace` | `pod.metadata.namespace` | — |
| `Priority` | `pod.spec.priority` | 默认 0 |
| `Priority Class Name` | `pod.spec.priorityClassName` | 缺省时省略 |
| `Service Account` | `pod.spec.serviceAccountName` | — |
| `Node` | `pod.spec.nodeName` + `pod.status.hostIP` | 拼成 `worker-126/10.x.x.x` |
| `Start Time` | `pod.status.startTime` | ISO8601 |
| `Labels` | `pod.metadata.labels` | 多行展开 |
| `Annotations` | `pod.metadata.annotations` | 多行展开 |
| `Status` | `pod.status.phase` | `Pending` / `Running` / `Succeeded` / `Failed` / `Unknown` |
| `IP` / `IPs` | `pod.status.podIP` / `pod.status.podIPs` | — |
| `Controlled By` | `pod.metadata.ownerReferences` | 取首个 owner |
| `Init Containers` / `Containers` | `pod.spec.initContainers` / `pod.spec.containers` 合并 `pod.status.{init,}ContainerStatuses` | 包含 Image / Image ID / State / Reason / Ready / Restart Count / Env / Mounts 等 |
| `Conditions` | `pod.status.conditions` | `PodScheduled` / `Initialized` / `Ready` / `ContainersReady` |
| `Volumes` | `pod.spec.volumes` | 按 source 类型分支展开 |
| `Tolerations` | `pod.spec.tolerations` | — |
| `Events` | `listNamespacedEvent` 过滤 + `lastTimestamp / type / reason / source / message` | 末尾区块 |

> 文本仅作展示与导出（`.txt`），不会被前端再解析为结构化字段。

## 3. 日志 Tab：Loki HTTP API

实现：
- 客户端：[`packages/services/loki/client.ts`](../../../../packages/services/loki/client.ts)
- 查询：[`packages/services/loki/query.ts`](../../../../packages/services/loki/query.ts)
- 优雅退化决策：[`packages/services/cyclops/application/instance.ts`](../../../../packages/services/cyclops/application/instance.ts) → `detectHostnameLabel` / `buildLogQuery`

### 3.1 调用的 Loki 接口

| Endpoint | 触发时机 | 入参 | 用途 |
| --- | --- | --- | --- |
| `GET /loki/api/v1/labels` | 首次 detect | — | 列 stream labels，判断有无 `hostname` |
| `GET /loki/api/v1/detected_labels` | stream label 未命中 | `query={namespace="..."} & start & end` (近 5min) | 列 detected label，判断 `hostname` 是否作为 detected metadata 出现 |
| `GET /loki/api/v1/query_range` | 每次拉日志（首屏 + 5s 轮询） | `query / start / end / limit / direction=backward` | 拉日志区间 |

> 探测结果在进程内缓存：成功 5min（`HOSTNAME_PROBE_TTL_MS`），失败 30s（`HOSTNAME_PROBE_FAILURE_TTL_MS`）。

### 3.2 三态决策与 LogQL 模板

`detectHostnameLabel(namespace)` 返回 `HostnameLocation`，决定 `buildLogQuery` 使用哪种 LogQL：

| `HostnameLocation` | 触发条件 | `mode` 业务字段 | LogQL 模板 | 语义 |
| --- | --- | --- | --- | --- |
| `stream-label` | `/labels` 命中 `hostname` | `pod-stream` | `{namespace="<ns>", hostname="<pod>"}` | pod 级（最理想） |
| `metadata` | `/detected_labels` 命中 `hostname` | `pod-metadata` | `{namespace="<ns>"} \| hostname="<pod>"` | pod 级（structured metadata 过滤） |
| `missing` | 都未命中（含 detect 异常） | `service` | `{namespace="<ns>", app="<pod app>"}` | app 级聚合，多副本日志会**合并展示** |

### 3.3 日志条目字段映射

`queryRange` 把 Loki `streams[].values: [tsNs, line][]` 扁平化后按 `tsNs` 升序合并：

| 业务字段 (`LogEntry`) | 来源 | 备注 |
| --- | --- | --- |
| `tsNs` | `streams[].values[i][0]` | 纳秒时间戳，**字符串保留**（避免 JS Number 精度丢失），客户端用 `BigInt` 比较 |
| `line` | `streams[].values[i][1]` | 原始日志行（应用 stdout/stderr 内容） |
| `stream` | `streams[].stream` | 该批日志的 stream labels（如 `{app, namespace, service_name, node, ...}`） |

fallback service 模式下，`app` 来自 Kubernetes pod 元数据到 Loki 标签的采集映射：优先使用 `pod.metadata.labels["app.kubernetes.io/name"]`，缺失时退化为 `pod.spec.containers[0].name`。

为避免单次 Loki `query_range` 响应过大导致请求超时或 abort，`getApplicationInstanceLogs` 会按 `DEFAULT_POLL_BATCH_SIZE = 50` 分批向前翻页查询，直到达到调用方传入的 `limit`、Loki 返回不足一批、没有更多数据，或游标早于 `startNs`。服务层仍返回按时间升序合并后的 `entries`，`lastNs` 继续指向本次结果中的最新日志时间戳。

### 3.4 当前 stage Loki 实测（2026-05）

`http://192.168.198.111:9080` 探测结果：

- stream labels: `__stream_shard__`, `app`, `filename`, `level`, `namespace`, `node`, `service_name`
- detected labels（`namespace="sample-app-uat"`，近 5min）: `level`, `app`, `service_name`, `node`, `namespace`

**未配置 `hostname`，所以当前所有环境实际跑在 `service` 模式**。日志 JSON body 内的 `node` 字段是 K8s 节点名，不能用来区分 pod。

### 3.5 切换到 pod 模式的运维路径

任选其一即可，前端**无需改动**，下次 detect 缓存过期（≤5min）后自动切换：

1. **Stream label**（推荐）：在 Loki 采集端（Promtail / Alloy / Vector）`relabel` 把 K8s `pod_name` 写到 `hostname` stream label。后续每条日志的 stream 多一个 `hostname="<pod>"`。
2. **Structured metadata**：在采集端把 `pod_name` 作为 structured metadata 推送，`detected_labels` 会自动识别为 `hostname` 字段。

## 4. 错误退化与边界

| 场景 | 行为 |
| --- | --- |
| `appId` / `serviceName` / `instanceName` 任一不存在 | facade 抛 `ApplicationInstanceNotFoundError` → page 调 `notFound()` → 404 |
| `readNamespacedPod` 抛 404 | `pod-describe` 返回 `null` → page `notFound()` |
| `listLabels` / `listDetectedLabels` 抛错 | detect 退化为 `missing`（service 模式），失败结果缓存 30s |
| `queryRange` 抛错 | server action `pollInstanceLogsAction` 返回 `{ entries: [], error: "拉取日志失败" }`，UI 显示红色 banner，轮询继续 |
| 日志列表已达 `MAX_BUFFERED_ENTRIES = 5000` | 客户端只保留尾部 5000 条，避免无限增长 |

## 5. 环境变量

| 变量 | 必填 | 用途 | 默认 / 示例 |
| --- | --- | --- | --- |
| `KUBERNETES_KUBECONFIG_PATH` | 可选覆盖 | kubeconfig 路径 | `data/kube_config.placeholder` |
| `KUBERNETES_CONTEXT` | 可选 | 多 context kubeconfig 时强制选用 | `z-haivivi-stage` |
| `LOKI_ENDPOINT` | 必填 | Loki HTTP gateway | dev: `http://192.168.198.111:9080`<br>prod: `http://loki-gateway.loki` |
| `LOKI_TIMEOUT_MS` | 可选 | 单次请求超时 | `15000` |
| `LOKI_BASIC_AUTH` | 可选 | `user:pass` Basic auth | — |

详见 `.env.example`。
