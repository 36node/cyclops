# 应用单服务控制

> **已下线（2026-11）**：本文描述的是旧的部署链路（runner + Ansible playbook + webhook），相关代码已删除，仅作历史参考。现在的做法见 [应用部署](../../deploy/overview.md)。

## 1. 背景与目标

对应功能：应用详情页服务卡片右上角「更多操作」菜单。

本功能为已部署服务提供运行态控制：

- `Deployment` / `StatefulSet` 支持停止、重启。
- `CronJob` 支持启用、禁用。
- 不支持直接管理一次性 `Job`。

运行态控制只修改 Kubernetes 当前 workload，不写回 Cyclops 应用配置。以停止服务为例，本次操作会把当前 Kubernetes workload 副本数改为 `0`，但下次重新部署应用时，服务可能按应用配置重新启动。

---

## 2. 数据流与分层

```text
apps/admin
  -> apps/admin server action
    -> services/cyclops/application
      -> services/kubernetes/application
        -> Kubernetes API
```

职责边界：

| 层级 | 职责 |
| --- | --- |
| `apps/admin` | 展示服务菜单、触发 server action、展示 toast、刷新页面 |
| `services/cyclops/application` | 根据 `appId + serviceName + serviceType` 校验服务是否在配置白名单内，并调用 Kubernetes 控制入口 |
| `services/kubernetes/application` | 使用 Kubernetes Node.js client 修改 Deployment / StatefulSet / CronJob |
| Kubernetes API | 执行 workload spec 更新 |

admin 不直接调用 Kubernetes，也不使用 `kubectl` / kubernetes-cli。

---

## 3. 前端交互

服务卡片右上角在 `service.isDeployed=true` 时展示「更多操作」菜单。

普通服务菜单：

```text
更多操作
重启
停止
```

CronJob 菜单：

```text
更多操作
启用
禁用
```

CronJob 菜单项按当前服务状态控制可用性：

| 当前状态 | 可操作项 |
| --- | --- |
| `DISABLED` | 启用 |
| 非 `DISABLED` | 禁用 |

操作提交后：

1. server action 调用服务层。
2. 成功后 `revalidatePath("/applications/${appId}")`。
3. 客户端 toast 提示操作已提交。
4. 客户端 `router.refresh()` 拉取最新服务状态。

页面还会按环境变量定时自动刷新，并提供手动刷新按钮，保证服务控制后的状态可以尽快回到最新值：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `APPLICATION_REFRESH_MS` | `30000` | 应用详情页自动刷新间隔 |

---

## 4. 服务控制规则

### 停止服务

支持类型：

- `Deployment`
- `StatefulSet`

Kubernetes 行为：

```text
spec.replicas = 0
```

说明：

- 该操作会触发 Kubernetes 缩容当前 workload。
- 不持久化到 Cyclops 应用配置。
- 下次应用部署时，服务可能按配置重新启动。

### 重启服务

支持类型：

- `Deployment`
- `StatefulSet`

Kubernetes 行为：

```text
spec.template.spec.containers[].env.MANUAL_RESTART_AT = $DATE_TIME_NOW
```

如果当前 `spec.replicas=0`，同时设置：

```text
spec.replicas = 1
```

说明：

- Kubernetes 没有通用的 `restart=true` 字段。
- Deployment / StatefulSet 通过 Pod template 变化触发 rollout。
- 当前实现按技术约定更新每个 container 的 `MANUAL_RESTART_AT` 环境变量。
- 已存在 `MANUAL_RESTART_AT` 时更新其值；不存在时追加。

### 启用 / 禁用 CronJob

支持类型：

- `CronJob`

Kubernetes 行为：

```text
启用：spec.suspend = false
禁用：spec.suspend = true
```

说明：

- 禁用后即使到调度时间，CronJob 也不会创建新的 Job。
- 禁用后服务状态为 `DISABLED`，页面文案为「禁用中」。
- 启用后服务状态重新按 CronJob 当前运行态推导。

---

## 5. 状态影响

新增服务状态：

```ts
type ApplicationServiceStatus =
  | "PENDING"
  | "RUNNING"
  | "TERMINATING"
  | "STOPPED"
  | "DISABLED"
  | "ERROR";
```

状态推导优先级：

1. Kubernetes 资源不存在：`PENDING`
2. `CronJob` 且 `spec.suspend=true`：`DISABLED`
3. 无实例：`STOPPED`
4. 任一实例异常：`ERROR`
5. 全部实例运行中：`RUNNING`
6. 全部实例停止中：`TERMINATING`
7. 全部实例完成：`STOPPED`
8. 其他无错误混合态：`RUNNING`

`DISABLED` 是服务层状态，不上升为应用层状态。应用层仍只聚合为：

```ts
type ApplicationDeployStatus = "DEPLOYED" | "UNDEPLOYED";
```

---

## 6. 错误处理

| 场景 | 处理 |
| --- | --- |
| `appId` 不存在 | 服务层抛错，server action 返回结构化错误 |
| 服务不在配置白名单内 | 服务层抛错，server action 返回结构化错误 |
| 对 CronJob 执行停止 / 重启 | Kubernetes 控制层抛错 |
| 对 Deployment / StatefulSet 执行启用 / 禁用 | Kubernetes 控制层抛错 |
| Kubernetes 资源缺少必要 `spec` | Kubernetes 控制层抛错 |
| Kubernetes 鉴权 / 网络 / 证书错误 | 继续抛出，由 server action 归一化为错误结果 |

---

## 7. 相关文件

| 文件 | 说明 |
| --- | --- |
| `apps/admin/app/(authenticated)/applications/[appId]/action.ts` | 应用详情页服务控制 server actions |
| `apps/admin/app/(authenticated)/applications/[appId]/components/application-service-menu.tsx` | 服务卡片更多操作菜单 |
| `services/cyclops/application/action.ts` | Cyclops 单服务控制业务入口 |
| `services/cyclops/application/status.ts` | 服务状态推导，包含 `DISABLED` |
| `packages/kubernetes/application/service-control.ts` | Kubernetes Deployment / StatefulSet / CronJob 控制实现 |

---

## 8. 验证

本功能至少需要通过：

```bash
pnpm --filter admin typecheck
pnpm --filter @repo/services typecheck
pnpm check
```

联调建议：

- 对运行中的 Deployment 执行停止，确认副本数变为 `0`，页面状态变为「已停止」。
- 对已停止的 Deployment 执行重启，确认副本数恢复为 `1`，并触发新 Pod 创建。
- 对 CronJob 执行禁用，确认 `spec.suspend=true`，页面状态变为「禁用中」。
- 对禁用中的 CronJob 执行启用，确认 `spec.suspend=false`，页面状态按实际运行态恢复。
