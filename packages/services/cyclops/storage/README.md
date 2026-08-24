# `services/cyclops/storage`

面向 Cyclops admin 的业务级存储监控服务。

## 导出

- `listStorageNodes()` — 返回真实 Ceph 存储节点；启用 test harness 时再追加虚拟节点。
- `listStorageCapacitySeries(range)` — 从 `services/ceph` 拉取存储容量使用率趋势序列。
- `getTestHarnessStorageNodes()` / `setTestHarnessStorageNodes(input)` — 读取与替换 QA 用的 test harness 配置。

## 依赖关系

```mermaid
flowchart LR
  CyclopsStorage["services/cyclops/storage"]
  Ceph["services/ceph"]
  Prometheus["services/prometheus"]
  Redis["Redis cyclops:test-harness:storage-nodes"]
  CyclopsStorage -->|"存储节点 / 容量趋势"| Ceph
  Ceph --> Prometheus
  CyclopsStorage -->|"test harness"| Redis
```

## 相关文档

- PromQL 映射：
  [`docs/engineering/monitoring/storage/promql-mapping.md`](../../../../docs/engineering/monitoring/storage/promql-mapping.md)
- Test harness API 与 QA 流程：
  [`docs/engineering/monitoring/storage/test-harness.md`](../../../../docs/engineering/monitoring/storage/test-harness.md)

## 备注

- Test harness 配置以 JSON 数组写入 Redis key
  `cyclops:test-harness:storage-nodes`，整体读写。
- 存储容量在 service 边界以 `number`（字节）暴露。
- 按 workspace 命名规范，枚举/字符串状态统一使用 `status`，`state` 保留给对象型
  数据。
