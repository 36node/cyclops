# `services/cyclops/node`

面向 Cyclops admin 的业务级节点监控服务。

## 导出

- `listNodes()` — 返回真实 Kubernetes 节点；启用 test harness 时再追加虚拟节点。
- `listNodeMetrics(kind, range)` — 从 `services/prometheus` 拉取 CPU 或内存趋势序列。
- `getTestHarnessNodes()` / `setTestHarnessNodes(input)` — 读取与替换 QA 用的 test harness 配置。

## 依赖关系

```mermaid
flowchart LR
  CyclopsNode["services/cyclops/node"]
  Kubernetes["services/kubernetes"]
  Prometheus["services/prometheus"]
  Redis["Redis cyclops:test-harness:nodes"]
  CyclopsNode -->|"listNodes"| Kubernetes
  CyclopsNode -->|"CPU / 内存指标"| Prometheus
  CyclopsNode -->|"test harness"| Redis
```

## 相关文档

- PromQL 映射与 stage 验证：
  [`docs/engineering/monitoring/node/promql-mapping.md`](../../../../docs/engineering/monitoring/node/promql-mapping.md)
- Test harness API 与 QA 流程：
  [`docs/engineering/monitoring/node/test-harness.md`](../../../../docs/engineering/monitoring/node/test-harness.md)

## 备注

- Test harness 配置以 JSON 数组写入 Redis key `cyclops:test-harness:nodes`，整体
  读写；磁盘容量在 service 边界以 `number`（字节）暴露。
- 按 workspace 命名规范，枚举/字符串状态统一使用 `status`，`state` 保留给对象型
  数据。
