# 存储监控 Test Harness

存储监控 Test Harness 让 QA 在不修改 Prometheus 数据的前提下，往 admin
存储节点列表里注入虚拟节点。

## 启用方式

设置服务端环境变量：

```bash
TEST_HARNESS_ENABLED=true
```

未启用时，`services/cyclops/storage` 只会返回来自 rook-ceph metrics 的真实存储节点。

## API

### 读取当前配置

```http
GET /api/test-harness/storage-nodes
```

响应：

```json
{
  "nodes": []
}
```

### 替换配置

```http
PUT /api/test-harness/storage-nodes
Content-Type: application/json
```

请求体可以是数组，也可以是带 `nodes` 字段的对象。

```json
{
  "nodes": [
    {
      "capacityBytes": 536870912000,
      "name": "stage-worker-13",
      "status": "NORMAL",
      "usedBytes": 161061273600
    },
    {
      "capacityBytes": 536870912000,
      "name": "stage-worker-12",
      "status": "WARNING",
      "usedBytes": 429496729600
    },
    {
      "capacityBytes": 536870912000,
      "name": "stage-worker-11",
      "status": "ERROR",
      "usedBytes": 536870912000
    }
  ]
}
```

## 字段

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `name` | string | 虚拟存储节点名，需唯一。 |
| `status` | `NORMAL` \| `WARNING` \| `ERROR` | 命名遵循 status 而不是 state。 |
| `capacityBytes` | number | 节点总容量，以字节为单位的非负整数。 |
| `usedBytes` | number | 节点已用容量，以字节为单位的非负整数，不得超过 `capacityBytes`。 |

## 校验

`PUT` 在以下情况下会以 HTTP 400 拒绝：

- 请求体中两个节点的 `name` 重复
- 任一必填字段缺失或类型不正确
- `capacityBytes` / `usedBytes` 不是非负整数
- `usedBytes` 超过 `capacityBytes`

## 合并行为

- 先从 `services/ceph` 加载真实存储节点。
- 当 `TEST_HARNESS_ENABLED=true` 时，把 Redis 里的虚拟存储节点拼接在后面，并标记
  `isVirtual: true`。
- 虚拟存储节点不会生成趋势序列，存储容量使用率图表只展示来自 Prometheus /
  rook-ceph 的真实数据。

## 存储

虚拟节点配置以 JSON 数组形式存储在 Redis 的
`cyclops:test-harness:storage-nodes` key 中，整体读写、整体覆盖：

- `GET` 一次 `GET` 命令，无任何索引开销。
- `PUT` 校验通过后，非空列表用 `SET` 整体覆盖，空列表用 `DEL` 清空。
- 复用 `REDIS_URL`，与 BullMQ 共享同一个 Redis 实例，本地 / stage / 生产无需
  任何额外的副本集或事务配置。
