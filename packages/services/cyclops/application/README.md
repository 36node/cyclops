# Cyclops 应用配置与状态

## 概述

`services/cyclops/application` 负责读取 Cyclops 应用配置，聚合 Kubernetes 实时状态，输出给 admin 使用的稳定业务 DTO，并提供应用部署任务创建和单个服务的运行态控制入口。

该模块处理应用配置、部署态、服务状态、实例状态、应用级部署/重新部署任务创建和单服务控制动作，不直接处理页面文案，也不直接执行 Kubernetes 应用部署；实际 playbook 执行由 runner 消费任务完成。

---

## 数据来源

### Cyclops 配置文件

配置文件路径由 `CYCLOPS_APP_CONFIG_PATH` 指定：

```text
CYCLOPS_APP_CONFIG_PATH=data/app.config.json
```

相对路径会基于当前进程的 `process.cwd()` 解析。默认路径为 `data/app.config.json`；当默认路径读取失败时，会兼容从 monorepo 根目录读取：

```text
apps/admin/data/app.config.json
```

配置结构：

```json
{
  "inventory": "z-aliyun-stage",
  "applications": [
    {
      "id": "sample-app-uat",
      "name": "Sample App",
      "namespace": "sample-app-uat",
      "playbook": {
        "image": "harbor.36node.com/cyclops/cluster",
        "site": "sample-app",
        "tag": "main",
        "externalHelmChart": {
          "registry": "harbor.36node.com"
        },
        "extraVars": {
          "deploy": {
            "default": "uat",
            "overridable": false
          },
          "cronjob_schedule": {
            "default": "*/10 * * * *",
            "overridable": true,
            "label": "CronJob schedule",
            "input": {
              "type": "cron"
            }
          }
        }
      },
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
| `id` | 配置 `applications[].id` | 应用路由和查询标识 |
| `name` | 配置 `applications[].name` | 应用展示名称 |
| `namespace` | 配置 `applications[].namespace` | Kubernetes namespace |
| `playbook.image` | 配置 `applications[].playbook.image` | runner 要拉取的 Ansible playbook 镜像 |
| `playbook.tag` | 配置 `applications[].playbook.tag` | playbook 镜像 tag |
| `playbook.site` | 配置 `applications[].playbook.site` | Ansible playbook 站点名，仅用于 runner 执行路径 |
| `playbook.externalHelmChart.registry` | 配置 `applications[].playbook.externalHelmChart.registry` | 可选；存在时 runner 会在 playbook 容器内先执行 `helm registry login` |
| `playbook.extraVars` | 配置 `applications[].playbook.extraVars` | 传给 ansible-playbook 的额外变量 |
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

以 namespace 是否存在为唯一判定依据，避免卸载过程中 Service 已删除但 Pod 还在 `Terminating` 时被误判为未部署，从而触发新的部署任务与正在收尾的资源冲突。

| 状态 | 规则 |
| --- | --- |
| `DEPLOYED` | namespace 存在（无论 Service / Pod 是否齐全） |
| `UNDEPLOYED` | namespace 不存在 |

### 服务状态

| 状态 | 规则 |
| --- | --- |
| `PENDING` | 资源不存在，还未部署 |
| `RUNNING` | 所有实例都是 `Running`，或没有错误实例的运行态混合状态 |
| `TERMINATING` | 所有实例都是 `Terminating` |
| `STOPPED` | 没有实例，或实例都停止完毕 / `Completed` |
| `DISABLED` | CronJob `spec.suspend=true` |
| `ERROR` | 任一实例状态是 `Error` |

### 实例状态

| 状态 | 规则 |
| --- | --- |
| `Warning` | Pod 尚未 Ready，或 container waiting reason 不属于错误类原因 |
| `Running` | Pod Ready condition 为 `True` |
| `Terminating` | Pod 存在 `metadata.deletionTimestamp` |
| `Error` | container terminated reason 为 `Error`、container waiting reason 为错误类原因，或 Pod phase 为 `Failed` |
| `Completed` | container terminated reason 为 `Completed`，或 Pod phase 为 `Succeeded` |

---

## 模块边界

### 对 admin 暴露

```ts
listApplications(): Promise<ApplicationConfig[]>
getApplicationDetail(appId: string): Promise<ApplicationDetail | null>
deployApplication(input: DeployApplicationInput): Promise<Task>
redeployApplication(input: DeployApplicationInput): Promise<Task>
uninstallApplication(input: UninstallApplicationInput): Promise<Task>
stopApplicationService(input: ApplicationServiceActionInput): Promise<void>
restartApplicationService(input: ApplicationServiceActionInput): Promise<void>
enableCronJobApplicationService(input: ApplicationServiceActionInput): Promise<void>
disableCronJobApplicationService(input: ApplicationServiceActionInput): Promise<void>
```

`appId` 不存在时，`getApplicationDetail(appId)` 返回 `null`，由 admin 页面转成 `notFound()`。

服务控制入口通过 `appId + serviceName + serviceType` 查找配置中的服务白名单，只有配置内服务可以被操作。

`deployApplication()` / `redeployApplication()` / `uninstallApplication()` 只创建 `ANSIBLE_PLAYBOOK_APPLY` 任务，不直接执行 Ansible。任务参数包含 `action`、`applicationId`、`site`、`inventory`、`playbookPath`、`image`、`tag` 和 `extraVarsJson`；配置了 `playbook.externalHelmChart.registry` 时还会包含 `externalHelmChartRegistry`。其中 `applicationId` 用于 Cyclops 任务归属，`site` 仅用于 runner 拉取 playbook 镜像后执行指定站点脚本。

`getApplicationDetail()` 会附带当前应用最近的 playbook 任务摘要 `deployTask`：优先返回 `PENDING` / `RUNNING`，没有 active task 时仅返回最新 `ERROR`。该字段用于 admin 页面持续禁用部署 / 卸载按钮、区分任务 action 文案并触发一次性失败 toast，不改变 Kubernetes 部署态推导。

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
| namespace 不存在 | 返回未部署应用详情（`isDeployed=false`） |
| namespace 存在 | 应用 `isDeployed=true`，即使所有 Service 资源都不存在 |
| 单个服务资源不存在 | 服务 `isDeployed=false`，状态为 `PENDING` |
| 服务控制时 `appId` 不存在 | 抛错，由 admin server action 转成结构化错误 |
| 服务控制时服务不在配置白名单内 | 抛错，由 admin server action 转成结构化错误 |
| 对不支持的类型执行控制动作 | 抛错，由 admin server action 转成结构化错误 |
| Kubernetes 鉴权 / 网络 / 证书错误 | 继续抛出，不吞掉真实错误 |

### 应用级部署动作

| 动作 | 行为 | 说明 |
| --- | --- | --- |
| 部署应用 | 创建 `ANSIBLE_PLAYBOOK_APPLY` 任务 | `action` 固定为 `deploy`，playbook 路径约定为 `playbooks/sites/${application.playbook.site}/deploy.yaml` |
| 重新部署应用 | 创建同类型任务 | 依赖 playbook 可重入；业务层阻止同一 `applicationId` 的 PENDING/RUNNING playbook 任务重复提交 |
| 卸载应用 | 创建同类型任务 | `action` 固定为 `uninstall`，playbook 路径约定为 `playbooks/sites/${application.playbook.site}/uninstall.yaml`；创建前校验 namespace 存在 |

### 非本模块职责

- 不直接调用页面组件。
- 不返回页面展示文案。
- 不在服务层直接运行 ansible-playbook 或修改 Kubernetes 应用资源。
- 不实现配置页面、部署历史 UI。
