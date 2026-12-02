# 节点监控 PromQL 映射

本文档记录 admin 节点监控页面使用的 Prometheus 查询，以及在 stage Prometheus
（`http://192.168.198.111:9090`）上的验证结果。

> **多集群**：下面的 PromQL 是不加集群条件时的写法。设置了 `CYCLOPS_LOCAL_CLUSTER_ID` 并且有不止一个集群时，每个选择器都会加上 `cluster` 条件，由 `packages/prometheus/scope.ts` 统一注入；「全部集群」时每个集群各查一次，列表多一列「集群」，趋势图的曲线名是 `<集群>/<节点>`。见[监控页面按集群查询](../multi-cluster.md)。

## 时间范围

| 范围 | 查询区间 | 步长 |
| --- | --- | --- |
| `24h` | 最近 24 小时 | `2m` |
| `7d` | 最近 7 天 | `15m` |
| `30d` | 最近 30 天 | `1h` |

## 节点列表字段

| 字段 | PromQL | 处理方式 |
| --- | --- | --- |
| `name` / `internalIp` | `kube_node_info` | 读取 `node` 与 `internal_ip` label。`internal_ip` 用来把 kube-state-metrics 的节点名与 node-exporter 的 `instance="<ip>:9100"` 关联起来。 |
| `status` | `kube_node_status_condition{condition="Ready"} == 1` | 取生效的 `status` label：`true` -> `RUNNING`，`false` -> `NOT_READY`，`unknown` 或缺失 -> `UNKNOWN`。 |
| `ageDays` | `kube_node_created` | `Math.floor((now - value) / 86400)`。 |
| `lastBootAt` | `node_boot_time_seconds` | 把秒级时间戳转换为 `Date`。 |
| `diskTotalBytes` | `node_filesystem_size_bytes{fstype=~"ext4\|xfs\|btrfs\|zfs",mountpoint!~"^/run.*"}` | 优先 `mountpoint="/"`，缺失时回退到容量最大的合规挂载点。 |
| `diskUsedBytes` | `size - node_filesystem_avail_bytes{fstype=~"ext4\|xfs\|btrfs\|zfs",mountpoint!~"^/run.*"}` | 与 `diskTotalBytes` 选用相同的挂载点。 |

### 没有 kube-state-metrics 的集群

`kube_node_info` 没有结果时（经网关上报的集群只采集 node-exporter 和 cAdvisor），节点改从 `node_uname_info` 列出：

| 字段 | 来源 |
| --- | --- |
| `name` | `instance` 不是 IP 时用 `instance`（Alloy 把它设成节点名），是 IP 时用 `nodename` label |
| `internalIp` | `instance` 去掉端口，只用来和 `node_boot_time_seconds`、`node_filesystem_*` 对上 |
| `status` | 没有数据，显示为 `UNKNOWN` |
| `ageDays` | 没有数据，显示为 0 |

趋势图的曲线名用同样的规则。

## 趋势字段

### CPU 使用率

```promql
1 - avg by (instance)(rate(node_cpu_seconds_total{mode="idle"}[5m]))
```

`avg by (instance)` 会按核数对 idle 速率取平均，所以查询本身已经按核归一化，
返回值落在 `0..1` 区间。

### 内存使用率

```promql
1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes
```

两个内存指标共享同一个 `instance` label，Prometheus 会自动对齐。

## Stage 验证

2026-05-08 在 stage Prometheus 上验证。

| 项目 | 实测值 |
| --- | --- |
| 节点数 | 11 个：`master-111`..`master-113`、`worker-121`..`worker-128` |
| 核数 | 每节点 16 核 |
| Ready 状态 | 加 `== 1` 过滤后所有节点 `status="true"` |
| CPU 使用率 | `1 - avg(idle)` 查询结果约 `1.4%` ~ `3.0%` |
| 内存使用率 | 约 `15%` ~ `40%` |
| 节点年龄 | 约 `145` ~ `249` 天 |
| 启动时间 | 约 `249` 天前 |
| 系统盘 | 每节点 `147 GB` ext4 根文件系统 |
| 可用磁盘 | 约 `27 GB` ~ `45 GB` |

## 备注

- `kube_node_status_condition{condition="Ready"}` 每个节点会返回三条序列
  （`status=true/false/unknown`），必须用 `== 1` 过滤掉非生效的。
- 磁盘查询限定文件系统类型以排除 `/boot/efi`（`vfat`）和内存型文件系统
  （`tmpfs`、`ramfs`），并通过 `mountpoint!~"^/run.*"` 排除 `/run` 系列挂载点。
- Service 层把数值统一暴露为比率（`0..1`，给图表用）和字节数（给磁盘字段用），
  UI 组件再格式化成百分比和易读的容量字符串。
