# Cyclops 应用配置与状态

## 概述

`services/cyclops/application` 负责读取 Cyclops 应用配置，聚合 Kubernetes 实时状态，输出给 admin 使用的稳定业务 DTO，并提供单个服务的运行态控制入口。

该模块处理应用配置、部署态、服务状态、实例状态和单服务控制动作，不直接处理页面文案，也不实现应用级部署、配置、卸载、重新部署等动作。

---

## 数据来源

### Cyclops 配置文件

配置文件路径由 `CYCLOPS_CONFIG_PATH` 指定：

```text
CYCLOPS_CONFIG_PATH=data/config.json
```

相对路径会基于当前进程的 `process.cwd()` 解析。默认路径为 `data/config.json`；当默认路径读取失败时，会兼容从 monorepo 根目录读取：

```text
apps/admin/data/config.json
```

配置结构：

```json
{
  "inventory": "z-aliyun-stage",
  "applications": [
    {
      "site": "sample-app",
      "name": "Sample App",
      "namespace": "sample-app-uat",
      "services": [
        {
          "type": "Deployment",
          "name": "sample-app-deployment"
        }
      ]
    }
  ]
}
```

### Kubernetes Application 模块

应用详情会调用 `services/kubernetes/application` 获取实时状态：

```text
getApplicationServiceStatus({ namespace, service })
```

`null` 表示对应 Kubernetes 资源不存在。

单服务控制动作会调用 `services/kubernetes/application` 修改 Kubernetes workload：

```text
stopApplicationService({ namespace, service })
restartApplicationService({ namespace, service })
setCronJobApplicationServiceSuspended({ namespace, service, suspended })
```

---

## 字段映射

| 业务字段 | 来源 | 说明 |
| --- | --- | --- |
| `site` | 配置 `applications[].site` | 应用路由和查询标识 |
| `name` | 配置 `applications[].name` | 应用展示名称 |
| `namespace` | 配置 `applications[].namespace` | Kubernetes namespace |
| `services` | 配置 `applications[].services` | 客户可管理服务白名单 |
| `service.name` | Kubernetes 资源名，缺失时用配置名 | 服务展示名称 |
| `service.type` | 配置 `services[].type` | 支持 `Deployment` / `StatefulSet` / `CronJob` |
| `service.version` | label / annotation / image tag | 缺失显示为空值 |
| `service.image` | Pod template 第一个 container image | MVP 只取第一个 container |
| `service.createdAt` | `metadata.creationTimestamp` | 缺失为 `null` |
| `instances` | Pod 列表 | 展示 workload 关联到的全部 Pod；Deployment / StatefulSet 通过 selector 查 Pod，CronJob 通过保留的 Jobs 查 Pod |

---

## 状态规则

### 应用部署态

| 状态 | 规则 |
| --- | --- |
| `DEPLOYED` | 任一配置服务在 Kubernetes 中存在 |
| `UNDEPLOYED` | namespace 不存在，或全部配置服务都不存在 |

### 服务状态

| 状态 | 规则 |
| --- | --- |
| `PENDING` | 资源不存在，还未部署 |
| `RUNNING` | 所有实例都是 `Running`，或没有错误实例的运行态混合状态 |
| `TERMINATING` | 所有实例都是 `Terminating` |
| `STOPPED` | 没有实例，或实例都停止完毕 / `Completed` |
| `DISABLED` | CronJob `spec.suspend=true` |
| `ERROR` | 任一实例状态是 `Error` 或 `CrashLoopBackOff` |

### 实例状态

| 状态 | 规则 |
| --- | --- |
| `Warning` | Pod 尚未 Ready，或 container waiting reason 不属于 `CrashLoopBackOff` / `Error` |
| `Running` | Pod Ready condition 为 `True` |
| `Terminating` | Pod 存在 `metadata.deletionTimestamp` |
| `CrashLoopBackOff` | container waiting reason 为 `CrashLoopBackOff` |
| `Error` | container terminated / waiting reason 为 `Error`，或 Pod phase 为 `Failed` |
| `Completed` | container terminated reason 为 `Completed`，或 Pod phase 为 `Succeeded` |

---

## 模块边界

### 对 admin 暴露

```ts
listApplications(): Promise<ApplicationConfig[]>
getApplicationDetail(site: string): Promise<ApplicationDetail | null>
stopApplicationService(input: ApplicationServiceActionInput): Promise<void>
restartApplicationService(input: ApplicationServiceActionInput): Promise<void>
enableCronJobApplicationService(input: ApplicationServiceActionInput): Promise<void>
disableCronJobApplicationService(input: ApplicationServiceActionInput): Promise<void>
```

`site` 不存在时，`getApplicationDetail(site)` 返回 `null`，由 admin 页面转成 `notFound()`。

服务控制入口通过 `site + serviceName + serviceType` 查找配置中的服务白名单，只有配置内服务可以被操作。

### 单服务控制动作

| 动作 | 支持类型 | Kubernetes 行为 | 说明 |
| --- | --- | --- | --- |
| 停止服务 | `Deployment` / `StatefulSet` | 更新 `spec.replicas=0` | 运行态操作，不写回 Cyclops 应用配置；下次部署应用可能按配置重新启动 |
| 重启服务 | `Deployment` / `StatefulSet` | 更新 Pod template 中每个 container 的 `MANUAL_RESTART_AT` env；若 `replicas=0` 则设置为 `1` | 通过 Pod template 变更触发 rollout |
| 启用 CronJob | `CronJob` | 更新 `spec.suspend=false` | 启用后状态重新按运行态规则推导 |
| 禁用 CronJob | `CronJob` | 更新 `spec.suspend=true` | 禁用后状态为 `DISABLED` / 禁用中 |

不支持直接管理一次性 `Job`。`Job` 仅作为 CronJob 的运行产物被观测。

### 错误处理

| 场景 | 处理 |
| --- | --- |
| namespace 不存在 | 返回未部署应用详情 |
| 单个服务资源不存在 | 服务 `isDeployed=false`，状态为 `PENDING` |
| 全部服务资源不存在 | 应用 `isDeployed=false` |
| 服务控制时 `site` 不存在 | 抛错，由 admin server action 转成结构化错误 |
| 服务控制时服务不在配置白名单内 | 抛错，由 admin server action 转成结构化错误 |
| 对不支持的类型执行控制动作 | 抛错，由 admin server action 转成结构化错误 |
| Kubernetes 鉴权 / 网络 / 证书错误 | 继续抛出，不吞掉真实错误 |

### 非本模块职责

- 不直接调用页面组件。
- 不返回页面展示文案。
- 不实现应用级部署、配置、卸载、重新部署动作。
