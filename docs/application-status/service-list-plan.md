# 应用状态与应用服务列表（未部署 + 已部署）开发方案

## 1. 背景与目标

对应功能：应用 / 【应用名】页面，用户可以查看当前应用的部署状态与服务列表。

本期目标：

- 通过配置文件获得应用列表、应用 namespace、客户可管理服务列表。
- 侧边栏继续基于配置文件展示应用列表。
- `services/cyclops` 调 `services/kubernetes` 获取服务实时状态、实例列表和实例状态。
- Kubernetes 访问使用 Node.js client，不使用 `kubectl` / kubernetes-cli。
- 支持未部署态和已部署态展示。
- 部署、配置、卸载、重新部署、实例详情按钮本期只展示，不实现动作。
- 已部署服务卡片支持单服务运行态控制：Deployment / StatefulSet 停止、重启；CronJob 启用、禁用。

验收点：

- 可以进入 `应用 / 【应用名】` 查看应用状态及服务列表。
- 可以先手动部署应用，再刷新页面查看 Kubernetes 实时状态。
- 未部署应用展示「暂未部署」页面，并展示「部署应用」「配置应用」按钮。

---

## 2. 数据流与分层

沿用节点监控模块已验证的分层方式：

```text
apps/admin
  -> services/cyclops/application
    -> services/kubernetes/application
      -> Kubernetes API
```

关键职责：

- `apps/admin`
  - 只调用 `services/cyclops/application`。
  - 不直接调用 Kubernetes。

- `services/cyclops/application`
  - 读取配置文件中的应用、namespace、services。
  - 调 `services/kubernetes/application` 获取每个服务的实时状态。
  - 推导应用部署态、服务状态、实例状态。
  - 校验单服务操作是否命中配置白名单，并调用 Kubernetes 控制入口。
  - 对 admin 输出稳定业务 DTO。

- `services/kubernetes/application`
  - 使用 Kubernetes Node.js client。
  - 读取 Deployment / StatefulSet / CronJob 和 Pod。
  - 修改 Deployment / StatefulSet / CronJob 以执行单服务控制。
  - 返回 Kubernetes 视角的原料数据，不处理页面文案。

```mermaid
flowchart LR
  Config["app.config.json"]
  Admin["apps/admin"]
  Cyclops["services/cyclops/application"]
  Kubernetes["services/kubernetes/application"]
  K8s["Kubernetes API"]

  Admin --> Cyclops
  Cyclops --> Config
  Cyclops --> Kubernetes
  Kubernetes --> K8s
```

---

## 3. 当前可复用能力

`packages/services` 现有结构已经能支撑本功能：

| 模块 | 可复用点 |
| --- | --- |
| `services/env.ts` | 统一管理环境变量，可补 Kubernetes client 配置 |
| `services/cyclops/application` | 已能读取并校验应用配置，是本功能聚合入口 |
| `services/kubernetes` | 当前已有节点资源访问层，可新增 application 子模块 |
| `services/cyclops/node` | 可参考其「业务层聚合底层资源」模式 |
| `services/cyclops/storage` | 可参考 test harness 设计，非本期 |
| `@repo/redis` | 后续 application test harness 可复用，非本期 |
| `services/cyclops/mq` | 后续部署 / 卸载 / 重新部署动作可走异步任务，非本期 |

当前配置文件已经包含本期所需字段：

```json
{
  "id": "sample-app-uat",
  "name": "Sample App",
  "namespace": "sample-app-uat",
  "services": [
    {
      "type": "Deployment",
      "name": "sample-app-deployment"
    }
  ]
}
```

---

## 4. Kubernetes 字段映射

本期配置支持三类可管理服务：

| type | Kubernetes API | 实例来源 |
| --- | --- | --- |
| `Deployment` | `AppsV1Api.readNamespacedDeployment` | 通过 `.spec.selector.matchLabels` 查全部关联 Pod |
| `StatefulSet` | `AppsV1Api.readNamespacedStatefulSet` | 通过 `.spec.selector.matchLabels` 查全部关联 Pod |
| `CronJob` | `BatchV1Api.readNamespacedCronJob` | 通过 CronJob 生成的 Jobs 查全部关联 Pod |

说明：

- 配置中不支持 `Job`。一次性 Job 由 ansible playbook 生成，名称不固定；平台纳入管理后容易和 ansible playbook 的生命周期冲突。
- `Job` 只作为 CronJob 的运行产物被观测，不作为平台可管理服务。

CronJob 与 Pod 的关联：

```text
CronJob -> Job -> Pod
```

处理方式：

1. 读取配置中的 CronJob。
2. list 同 namespace 下的 Jobs。
3. 过滤 `metadata.ownerReferences` 指向该 CronJob 的 Jobs。
4. 按 `status.startTime` 或 `metadata.creationTimestamp` 倒序排序 Jobs。
5. 通过 Pod ownerReferences 查询这些 Jobs 对应的 Pods。

因此 CronJob 仍然可以和 Pod 连接，但这是观测链路，不代表平台直接管理 Job。

实例列表统一展示 workload 关联到的全部 Pod，不按运行态过滤，也不只取最近一次
CronJob Job。

通用字段：

| 页面字段 | Kubernetes 来源 | 处理 |
| --- | --- | --- |
| 服务名称 | 配置 `services[].name` | 配置是客户可管理服务白名单 |
| 服务状态 | 资源 status | 在 cyclops 层归一化 |
| 服务版本 | label / annotation / image tag | 缺失为 `null` |
| 创建时间 | `metadata.creationTimestamp` | 转为 `Date \| null` |
| 镜像 | Pod template container image | MVP 取第一个 container image |
| 实例列表 | Workload 关联 Pod | 展示全部实例，不按运行态过滤 |
| 实例状态 | Pod phase / container state / deletionTimestamp | 归一化为 `Warning` / `Running` / `Terminating` / `CrashLoopBackOff` / `Error` / `Completed` |

版本提取优先级：

1. `app.kubernetes.io/version` label
2. `app.kubernetes.io/version` annotation
3. `version` label
4. `version` annotation
5. 第一个镜像 tag
6. `null`

---

## 5. 状态推导

业务状态值拆成三层：

- 应用层只关心是否部署。
- 服务层展示部署 / 运行状态。
- 实例层展示服务实例运行状态。

```ts
type ApplicationDeployStatus = "DEPLOYED" | "UNDEPLOYED";
type ApplicationServiceStatus =
  | "PENDING"
  | "RUNNING"
  | "TERMINATING"
  | "STOPPED"
  | "DISABLED"
  | "ERROR";
type ApplicationServiceInstanceStatus =
  | "Warning"
  | "Running"
  | "Terminating"
  | "CrashLoopBackOff"
  | "Error"
  | "Completed";
```

应用部署态文案：

| 状态值 | 文案 |
| --- | --- |
| `DEPLOYED` | 已部署 |
| `UNDEPLOYED` | 暂未部署 |

服务状态文案：

| 状态值 | 文案 |
| --- | --- |
| `PENDING` | 待部署 |
| `RUNNING` | 运行中 |
| `TERMINATING` | 停止中 |
| `STOPPED` | 已停止 |
| `DISABLED` | 禁用中 |
| `ERROR` | 异常 |

未部署判断：

```text
应用配置存在
且 namespace 不存在，或配置下所有客户可管理服务在 Kubernetes 中都找不到资源
=> isDeployed=false，展示「暂未部署」
```

服务状态：

| 状态 | 规则 |
| --- | --- |
| `PENDING` | 资源不存在，还未部署；用户无法操作，也没有日期 |
| `RUNNING` | 所有实例都是 `Running`，或没有错误实例的运行态混合状态 |
| `TERMINATING` | 所有实例都是 `Terminating` |
| `STOPPED` | 没有实例，或实例都停止完毕 / `Completed` |
| `DISABLED` | CronJob `spec.suspend=true` |
| `ERROR` | 只要有一个实例状态是 `Error` 或 `CrashLoopBackOff` |

实例状态：

| 状态 | 规则 |
| --- | --- |
| `Warning` | Pod 尚未 Ready，或 container waiting reason 不属于 `CrashLoopBackOff` / `Error` |
| `Running` | Pod Ready condition 为 `True` |
| `Terminating` | Pod 存在 `metadata.deletionTimestamp` |
| `CrashLoopBackOff` | container waiting reason 为 `CrashLoopBackOff` |
| `Error` | container terminated / waiting reason 为 `Error`，或 Pod phase 为 `Failed` |
| `Completed` | container terminated reason 为 `Completed`，或 Pod phase 为 `Succeeded` |

实例展示真实 Pod 名称，不再展示 `实例1` 这类序号名称。

应用部署态聚合：

```text
全部服务资源缺失 -> UNDEPLOYED，isDeployed=false
任一服务资源存在 -> DEPLOYED，isDeployed=true
```

注意：

- 应用层只有 `DEPLOYED` / `UNDEPLOYED` 两种状态。
- `待部署`、`运行中`、`停止中`、`已停止`、`禁用中`、`异常` 是服务层状态，不上升为应用层状态。
- 是否展示未部署页看 `deployStatus` 或 `isDeployed`。

---

## 6. 模块划分

建议新增 / 调整：

```text
packages/services/kubernetes/application/
  client.ts
  service-control.ts
  service-status.ts
  types.ts
  index.ts

packages/services/cyclops/application/
  action.ts
  config.ts
  detail.ts
  status.ts
  types.ts
  index.ts
```

`services/kubernetes/application` 导出：

```ts
getApplicationServiceStatus({
  namespace,
  service,
}): Promise<KubernetesApplicationService | null>
stopApplicationService({ namespace, service }): Promise<void>
restartApplicationService({ namespace, service }): Promise<void>
setCronJobApplicationServiceSuspended({
  namespace,
  service,
  suspended,
}): Promise<void>
```

`null` 表示资源不存在。

`services/cyclops/application` 导出：

```ts
listApplications(): Promise<ApplicationConfig[]>
getApplicationDetail(appId: string): Promise<ApplicationDetail | null>
stopApplicationService(input: ApplicationServiceActionInput): Promise<void>
restartApplicationService(input: ApplicationServiceActionInput): Promise<void>
enableCronJobApplicationService(input: ApplicationServiceActionInput): Promise<void>
disableCronJobApplicationService(input: ApplicationServiceActionInput): Promise<void>
```

建议 `ApplicationDetail`：

```ts
type ApplicationDetail = {
  deployStatus: ApplicationDeployStatus;
  id: string;
  isDeployed: boolean;
  name: string;
  namespace: string;
  services: ApplicationService[];
  site: string;
};
```

---

## 7. Kubernetes client 配置

`packages/services` 当前尚未引入 Kubernetes Node.js client，需要新增：

```json
{
  "dependencies": {
    "@kubernetes/client-node": "^1.x"
  }
}
```

环境变量建议：

| 变量 | 说明 |
| --- | --- |
| `KUBERNETES_KUBECONFIG_PATH` | 本地 / stage 调试 kubeconfig 文件 |
| `KUBERNETES_CONTEXT` | 可选，指定 kubeconfig context |

加载策略：

```text
有 KUBERNETES_KUBECONFIG_PATH -> loadFromFile
否则检测到 KUBERNETES_SERVICE_HOST 和 KUBERNETES_SERVICE_PORT -> loadFromCluster
否则 -> loadFromDefault
```

说明：`@kubernetes/client-node` 的 `loadFromCluster()` 在本地环境缺少
`KUBERNETES_SERVICE_HOST` / `KUBERNETES_SERVICE_PORT` 时不会可靠抛错，可能生成无效的
`https://undefined:undefined` API server。因此本地和 stage 调试默认走 kubeconfig，
只有明确处于 in-cluster 环境时才调用 `loadFromCluster()`。

client 与 API 实例应单例化，且只在 `services/kubernetes` 内部暴露。

---

## 8. 错误处理

| 场景 | 处理 |
| --- | --- |
| `appId` 不存在 | `getApplicationDetail` 返回 `null` |
| 单个服务资源不存在 | 服务 `isDeployed=false`，服务状态 `PENDING` |
| 所有服务资源不存在 | 应用 `isDeployed=false`，展示未部署页 |
| 部分服务存在、部分缺失 | 展示服务列表，缺失服务显示待部署 |
| namespace 不存在 | 应用 `isDeployed=false`，展示未部署页 |
| Kubernetes 鉴权 / 网络 / 证书错误 | 抛错，不吞掉真实问题 |
| 服务控制时 `appId` 不存在 | 抛错，由 admin server action 转成结构化错误 |
| 服务控制时服务不在配置白名单内 | 抛错，由 admin server action 转成结构化错误 |
| 对不支持的服务类型执行控制动作 | 抛错，由 admin server action 转成结构化错误 |

实现时需要封装 `isKubernetesNotFoundError(error)`：

- namespace 404 -> cyclops 层转换为应用未部署
- service resource 404 -> kubernetes 层返回 `null`，cyclops 层转换为单服务待部署
- 其他错误 -> throw

---

## 9. 技术优化点

- `services/cyclops/application/index.ts` 当前职责偏多，本功能加入后建议拆成 `config/detail/status/types`。
- 状态推导写成纯函数，方便单测和规则调整。
- 不要让 Kubernetes SDK 类型穿透到 admin 页面。
- 不要把展示文案作为服务层状态值，避免复用 `services/container` 中类型和值混用的问题。
- 本期不加缓存，保证手动部署后刷新即可看到最新状态。
- 单服务停止、重启、CronJob 启用 / 禁用是运行态控制，不写回 Cyclops 应用配置。
- 后续部署 / 卸载 / 重新部署适合走 `services/cyclops/mq` + runner 异步任务。
- 后续可参考节点 / 存储监控增加 application test harness。

---

## 10. 交付物清单

[] 代码：`packages/services` 新增 Kubernetes Node.js client 依赖。

[] 代码：`services/env.ts` 增加 Kubernetes client 环境变量。

[] 代码：`services/kubernetes/application` 子模块，读取 Deployment / StatefulSet / CronJob 与 Pod。

[] 代码：`services/kubernetes/application` 子模块，控制 Deployment / StatefulSet / CronJob。

[] 代码：`services/cyclops/application` 扩展 `getApplicationDetail(appId)`。

[] 代码：`services/cyclops/application` 增加单服务控制业务入口。

[] 代码：应用部署态、服务状态、实例状态推导函数。

[] 代码：admin `applications/[appId]` 页面接入应用详情，展示未部署态或服务列表。

[] 代码：admin `applications/[appId]` 服务卡片接入更多操作菜单。

[] 文档：`services/cyclops/application/README.md`，说明配置、数据流、状态推导与边界。

[] 文档：`docs/application-status/service-control.md`，说明单服务控制链路。

[] 联调：未部署应用验证未部署页；手动部署后验证服务列表和实例状态。

[] 验证：`pnpm --filter @repo/services typecheck`、`pnpm --filter admin typecheck`。

---

## 11. 非本期范围

- 部署应用 action。
- 配置应用页面。
- 卸载 / 重新部署 action。
- 实例详情页面。
- application test harness。
- Kubernetes events、日志、重启原因展示。
