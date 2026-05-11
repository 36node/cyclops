# 节点监控 Test Harness

节点监控 Test Harness 让 QA 在不修改 Prometheus 数据的前提下，往 admin
节点列表里注入虚拟节点。

## 启用方式

设置服务端环境变量：

```bash
TEST_HARNESS_ENABLED=true
```

未启用时，`services/cyclops/node` 只会返回来自 `services/kubernetes` 的真实节点。

## API

### 读取当前配置

```http
GET /api/test-harness/nodes
```

响应：

```json
{
  "nodes": []
}
```

### 替换配置

```http
PUT /api/test-harness/nodes
Content-Type: application/json
```

请求体可以是数组，也可以是带 `nodes` 字段的对象。

```json
{
  "nodes": [
    {
      "ageDays": 365,
      "diskMountpoint": "/",
      "diskTotalBytes": 214748364800,
      "diskUsedBytes": 193273528320,
      "internalIp": "10.0.0.250",
      "lastBootAt": "2026-01-01T00:00:00.000Z",
      "name": "qa-node-not-ready",
      "status": "NOT_READY"
    }
  ]
}
```

## 字段

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `name` | string | 虚拟节点名，需唯一。 |
| `internalIp` | string | 在节点表格中展示。 |
| `status` | `RUNNING` \| `NOT_READY` \| `UNKNOWN` | 命名遵循 status 而不是 state。 |
| `ageDays` | number | 非负整数。 |
| `lastBootAt` | ISO 日期字符串或 null | 作为最后启动时间显示。 |
| `diskTotalBytes` | number | 以字节为单位的整数。 |
| `diskUsedBytes` | number | 以字节为单位的整数。 |
| `diskMountpoint` | string 或 null | 通常是 `/`。 |

## 校验

`PUT` 在以下情况下会以 HTTP 400 拒绝：

- `diskUsedBytes > diskTotalBytes`
- 请求体中两个节点的 `name` 重复
- 任一必填字段缺失或类型不正确

## 合并行为

- 先从 `services/kubernetes` 加载真实节点。
- 当 `TEST_HARNESS_ENABLED=true` 时，把 Redis 里的虚拟节点拼接在后面，并标记
  `isVirtual: true`。
- 虚拟节点不会生成趋势序列，CPU 与内存图表只展示来自 Prometheus / node-exporter
  的真实数据。

## 存储

虚拟节点配置以 JSON 数组形式存储在 Redis 的 `cyclops:test-harness:nodes` key
中，整体读写、整体覆盖：

- `GET` 一次 `GET` 命令，无任何索引开销。
- `PUT` 校验通过后，非空列表用 `SET` 整体覆盖，空列表用 `DEL` 清空。
- 复用 `REDIS_URL`，与 BullMQ 共享同一个 Redis 实例，本地 / stage / 生产无需
  任何额外的副本集或事务配置。
