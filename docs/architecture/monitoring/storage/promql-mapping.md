# 存储监控 PromQL 映射

本文档记录 admin 存储监控页面使用的 rook-ceph / Prometheus 查询。

> **多集群**：存储查询不加 `cluster` 条件。只有管理集群有 Ceph，经网关上报的集群不采集；顶栏选中别的集群时，存储页面和概览的存储卡片不显示数据，只显示说明。见[监控页面按集群查询](../multi-cluster.md)。

## 时间范围

与节点监控保持一致：

| 范围 | 查询区间 | 步长 |
| --- | --- | --- |
| `24h` | 最近 24 小时 | `2m` |
| `7d` | 最近 7 天 | `15m` |
| `30d` | 最近 30 天 | `1h` |

## 存储节点列表字段

| 字段 | PromQL | 处理方式 |
| --- | --- | --- |
| `name` | `ceph_osd_metadata` | 读取 `hostname` label，把 OSD 聚合到 Kubernetes 节点维度。 |
| `status` | `ceph_osd_up{job="rook-ceph-mgr"}` + `ceph_osd_in{job="rook-ceph-mgr"}` | 按节点下全部 OSD 聚合，优先级：任一 OSD down -> `ERROR`；否则任一 OSD up + out -> `WARNING`；否则 `NORMAL`。 |
| `capacityBytes` | `ceph_osd_stat_bytes{job="rook-ceph-mgr"}` | 通过 `ceph_osd_metadata.hostname` 反查 daemon -> hostname，再按 hostname 聚合为节点总容量。 |
| `usedBytes` | `ceph_osd_stat_bytes_used{job="rook-ceph-mgr"}` | 与 `capacityBytes` 同口径按 hostname 聚合为节点已用容量；服务层会把 used 钳制到 `[0, capacityBytes]`，避免 mgr 抓取抖动导致瞬时越界。 |

> ⚠️ rook-ceph 同一个 OSD 的 `ceph_osd_stat_bytes` 等容量指标会被 `rook-ceph-mgr` 和 `rook-ceph-exporter` 各抓一次（实测 stage 上 11 个 OSD 出现 22 条 series）。如果不加 `job="rook-ceph-mgr"` 过滤，列表里的节点容量会翻倍。`ceph_osd_metadata` 只由 mgr 暴露，不存在该问题。

## 趋势字段

### 存储容量使用率

```promql
sum by (hostname) (
  ceph_osd_stat_bytes_used{job="rook-ceph-mgr"}
    * on (ceph_daemon) group_left(hostname)
      ceph_osd_metadata
)
/
sum by (hostname) (
  ceph_osd_stat_bytes{job="rook-ceph-mgr"}
    * on (ceph_daemon) group_left(hostname)
      ceph_osd_metadata
)
```

返回值在服务层收敛到 `0..1` 区间，UI 再格式化为百分比。

> 比率查询里，即使不加 `job` 过滤，分子分母的重复源会相互抵消、结果仍然正确；这里加上是为了和列表查询保持一致，同时减少 Prometheus 端无谓的合并计算。
>
> `group_left(hostname)` 在 stage 实测中没有 `many-to-many matching` 报错——左侧 `ceph_osd_stat_bytes*` 仅带 `ceph_daemon` / `instance` / `job` 等 OSD 维度的 label，不含 `hostname`，因此 `group_left` 安全地把 `ceph_osd_metadata` 的 `hostname` 拷贝过去。

## 备注

- 当前 stage Prometheus 已部署 rook-ceph monitoring（rook-ceph-mgr + rook-ceph-exporter）。
- Test harness 只注入虚拟存储节点列表，不生成虚拟趋势序列；该行为与节点监控一致。
