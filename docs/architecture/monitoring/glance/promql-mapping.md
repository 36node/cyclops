---
title: 监控概览 PromQL 映射
---

# 监控概览 PromQL 映射

本文档记录 admin `/monitoring/glance` 概览页七张卡片所使用的 Prometheus / Alertmanager / rook-ceph 查询，以及在 stage Prometheus（`http://192.168.198.111:9090`）上的验证结果。

数据源遵循技术文档：

| 类别 | 数据源 |
| --- | --- |
| 警报信息 | Prometheus rules API（`severity != "none"`） |
| 容器状态 | kube-state-metrics |
| 节点状态 | kube-state-metrics（节点状态） + node-exporter（磁盘 / 启动时间） |
| 存储集群状态 / 存储容量 | rook-ceph monitoring（mgr） |
| 集群 CPU / 内存 · usage、capacity | node-exporter |
| 集群 CPU / 内存 · allocatable / requests / limits | kube-state-metrics |
| 不使用 cadvisor | — |

> **多集群**：下面的 PromQL 是不加集群条件时的写法。设置了 `CYCLOPS_LOCAL_CLUSTER_ID` 并且有不止一个集群时，每个选择器都会加上 `cluster` 条件（如 `kube_pod_status_phase{cluster="k8s-prod",phase="Running"}`；管理集群是 `cluster=~"<id>|"`），由 `packages/prometheus/scope.ts` 统一注入。警报按告警实例的 `cluster` 标签过滤；存储（`ceph_*`）不加条件。见[监控页面按集群查询](../multi-cluster.md)。

## 警报信息

服务实现：`services/cyclops/glance/alert-summary.ts` → `packages/prometheus/alert-rules.ts`。

- HTTP：`GET /api/v1/rules`
- 客户端过滤 `rule.type == "alerting" && rule.labels.severity != "none"`，按 `state` 聚合。
- `state` → 业务状态：

| Prometheus `state` | 业务字段 | 中文标签 |
| --- | --- | --- |
| `firing` | `alerting` | 告警中 |
| `pending` | `pending` | 判定中 |
| `inactive` | `normal` | 正常 |

> 不直接走 Alertmanager API：Alertmanager 只承载 firing 之后的路由信息，**没有 pending / inactive 维度**，无法支撑"告警中 / 判定中 / 正常"三态。

### 整体状态映射

| 条件 | OverallStatus |
| --- | --- |
| `alerting > 0` | `error` |
| `pending > 0` | `warning` |
| 其他 | `healthy` |

## 容器状态

服务实现：`services/cyclops/glance/container-summary.ts`。

> UI 文案保留"容器状态 / 失败 / 运行中 / 运行成功"以兼容非 K8s 集群（VM / 裸机部署）的语义；K8s 下统一按 **Pod phase** 维度统计。

```promql
# 失败：Pod 整体失败（CronJob 失败历史 / 直接 Failed 的 Pod）
sum(kube_pod_status_phase{phase="Failed"} == 1)

# 运行中：仅 Running，不包含 Pending（长期 Pending 的 Pod 视为问题状态）
sum(kube_pod_status_phase{phase="Running"} == 1)

# 运行成功：Pod 全部容器正常退出（典型对应 Job / CronJob 跑完一次）
sum(kube_pod_status_phase{phase="Succeeded"} == 1)
```

### 为什么不用容器级指标

| 容器级方案 | 问题 |
| --- | --- |
| `kube_pod_container_status_terminated && reason="Completed"` 计运行成功 | init 容器、sidecar 退出也会被计入，数字与"Job 跑完几次"的业务认知脱节 |
| `kube_pod_container_status_waiting_reason{reason=~"CrashLoopBackOff\|..."}` 计失败 | 只反映"当前正在 backoff 的容器"，与 CronJob 失败历史等业务概念不对齐；CrashLoopBackOff 已经在告警卡 + Grafana 告警里露出，不必在概览里重复 |
| `kube_pod_container_status_running` 计运行中 | 同一个 Pod 多容器会重复计数，与"Pod 数"语义不一致 |

按 Pod phase 统计的取舍：

- 长期 Pending 的 Pod（如 minio 等待 PV）**不计入运行中**，需要在节点 / 存储维度排查。
- 处于 `Running` phase 但内含 CrashLoopBackOff 容器的 Pod **不计入失败**，由告警卡兜底。
- Pending Pod 三个统计值都不计入，因此 `failed + running + succeeded` 可能小于总 Pod 数，差额即为 Pending。

### 整体状态映射

| 条件 | OverallStatus |
| --- | --- |
| `failed > 0` | `error` |
| 其他 | `healthy` |

## 节点状态

服务实现：`services/cyclops/glance/node-summary.ts` → `services/cyclops/node/list.ts` → `packages/kubernetes/node/list.ts`。

底层 PromQL 与节点监控页一致，详见 [`docs/architecture/monitoring/node/promql-mapping.md`](../node/promql-mapping.md)，关键查询：

```promql
# 节点 ↔ 内网 IP 关联
kube_node_info

# 节点 Ready 状态（true / false / unknown）
kube_node_status_condition{condition="Ready"} == 1
```

`status` label 映射：`true → RUNNING`，`false → NOT_READY`，其余 → `UNKNOWN`。

### 整体状态映射

| 条件 | OverallStatus |
| --- | --- |
| `notReady > 0` | `error` |
| `unknown > 0` | `warning` |
| 其他 | `healthy` |

## 存储集群状态

服务实现：`services/cyclops/glance/storage-cluster.ts`。

```promql
max(ceph_health_status{job="rook-ceph-mgr"})
```

| `ceph_health_status` 取值 | 业务状态 | 颜色 |
| --- | --- | --- |
| `0` | `HEALTHY` | success |
| `1` | `WARNING` | warning |
| `≥ 2` | `ERROR` | destructive |
| `null`（无数据） | `null`（卡片显示"暂无数据"） | muted |

> 业务字面量与节点状态卡保持统一：`HEALTHY` / `WARNING` / `ERROR`。后端入口 `ceph_health_status` 的语义化映射在 `services/cyclops/glance/storage-cluster.ts`。

> 多 mgr 高可用部署时取最差状态作为集群整体状态。`ceph_health_status` 单源只暴露在 mgr 上，不需要担心和 `rook-ceph-exporter` 的双源问题（与 `ceph_osd_*` 系列不同）。
>
> 详情查询走 `ceph_health_detail`（本卡片不展开，预留给后续 drawer / 详情页）。

## 存储容量

服务实现：`services/cyclops/glance/cluster-capacity.ts`。

```promql
# 集群总容量（字节）
sum(ceph_cluster_total_bytes{job="rook-ceph-mgr"})

# 已用容量（字节）
sum(ceph_cluster_total_used_bytes{job="rook-ceph-mgr"})
```

可用容量在服务层算 `availBytes = max(0, capacityBytes - usedBytes)`。**不再 clamp** `usedBytes` 到 `capacityBytes`——若发生越界（mgr 抖动 / EC overhead），保留真实值方便排查。

卡片图例展示 **Used + Avail**（已用 / 可用），与 `ceph df` 的 `USED / AVAIL` 列对齐，并与饼图两块切片一一对应。所有字节值统一保留 1 位小数（除原始 `B`），与 Grafana 默认展示口径一致。

## 集群 CPU 状态

服务实现：`services/cyclops/glance/cluster-cpu.ts`。

| 字段 | 数据源 | PromQL |
| --- | --- | --- |
| `usage`（核） | node-exporter | `sum(1 - avg by (instance) (rate(node_cpu_seconds_total{mode="idle"}[5m])))` |
| `requests`（核） | kube-state-metrics | `sum(kube_pod_container_resource_requests{resource="cpu"} * on (namespace, pod) group_left() (kube_pod_status_phase{phase="Running"} == 1))` |
| `limits`（核） | kube-state-metrics | `sum(kube_pod_container_resource_limits{resource="cpu"} * on (namespace, pod) group_left() (kube_pod_status_phase{phase="Running"} == 1))` |
| `allocatable`（核） | kube-state-metrics | `sum(kube_node_status_allocatable{resource="cpu"})` |
| `capacity`（核） | node-exporter | `sum(count by (instance) (node_cpu_seconds_total{mode="idle"}))` |

要点：

- `requests` / `limits` 只统计 `phase="Running"` 的 Pod，避免 Failed / Succeeded 的历史 Pod 把数字撑大。
- `capacity` 用 node-exporter 推出"每节点逻辑核数之和"，与节点物理算力一致；**不用 `kube_node_status_capacity{resource="cpu"}`**（按规范 capacity 必须走 node-exporter）。
- 环图按 `value / capacity * 100%` 渲染弧长，`Capacity` 永远 100%（基准参考线）。

## 集群内存状态

服务实现：`services/cyclops/glance/cluster-memory.ts`。

| 字段 | 数据源 | PromQL |
| --- | --- | --- |
| `usage`（字节） | node-exporter | `sum(node_memory_MemTotal_bytes - node_memory_MemAvailable_bytes)` |
| `requests`（字节） | kube-state-metrics | `sum(kube_pod_container_resource_requests{resource="memory"} * on (namespace, pod) group_left() (kube_pod_status_phase{phase="Running"} == 1))` |
| `limits`（字节） | kube-state-metrics | `sum(kube_pod_container_resource_limits{resource="memory"} * on (namespace, pod) group_left() (kube_pod_status_phase{phase="Running"} == 1))` |
| `allocatable`（字节） | kube-state-metrics | `sum(kube_node_status_allocatable{resource="memory"})` |
| `capacity`（字节） | node-exporter | `sum(node_memory_MemTotal_bytes)` |

## Stage 验证

2026-05-13 在 stage Prometheus 上验证。

| 指标 | 实测值（量级） | 备注 |
| --- | --- | --- |
| 告警 firing | 个位数 | 与 [stage Grafana 告警列表](https://grafana.z-aliyun-stage.36node.com/alerting/list?search=state:firing) 数字对账，已剔除 `severity=none`（如 `Watchdog` / `InfoInhibitor`） |
| 容器 · 失败 | 个位数 | `kube_pod_status_phase{phase="Failed"}`，对应 CronJob 失败历史保留 + 直接 Failed Pod；与 `kubectl get pods -A --field-selector=status.phase=Failed \| wc -l` 一致。CrashLoopBackOff 仍在 `phase=Running`，由告警卡兜底，不在此处计数 |
| 容器 · 运行中 | 数百 | 与 `kubectl get pods -A --field-selector=status.phase=Running \| wc -l` 一致；长期 Pending 的 minio Pod（已知 3 个）不计入 |
| 容器 · 运行成功 | 视 Job 而定 | `kube_pod_status_phase{phase="Succeeded"}`，对应 CronJob 成功历史保留与已完成的 Job |
| 节点 · 运行中 | 11 | `master-111..113` + `worker-121..128` 全部 Ready |
| 节点 · 未就绪 / 未知 | 0 | 长期稳定 |
| Ceph 健康 | `HEALTHY` 或 `WARNING` | 取决于 OSD 状态；`ceph status` CLI 同步对账 |
| 存储容量 | TiB 量级 | 与 `ceph df` 一致 |
| CPU capacity | 176 cores | 11 节点 × 16 vCPU |
| CPU usage | 0.x cores（约 0.5%） | 业务负载非常低 |
| Memory capacity | TiB 量级 | 与 node-exporter `MemTotal` 之和一致 |

> 长期 Pending 的 minio Pod（已知 3 个）不会进入"运行中"，与排障预期一致。CrashLooping Pod 在 Pod phase 视图下不计入"失败"，会在告警卡和 Grafana 告警里能看到，避免重复露出。

## 备注

- 自动刷新由 admin `GLANCE_REFRESH_MS` 环境变量控制，默认 30s（详见 `apps/admin/env.ts`）。
- 页面整体使用 `Promise.allSettled` 并行拉取 7 路数据，单卡数据失败不影响其他卡片渲染；卡片底部会显示对应错误文案。
- 数字显示规则与设计稿一致：默认黑色，特殊状况下用 token 着色（红 = `text-destructive`、黄 = `text-warning`、绿 = `text-success`）；告警 / 节点段的数字 `> 0` 时跳转到对应列表页并按 status 预过滤。
