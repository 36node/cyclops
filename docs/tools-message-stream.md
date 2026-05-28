# 工具 - 消息流

本文档记录消息流（Message Stream）功能的数据流、模块结构与关键设计决策。

## 1. 功能概述

消息流页面展示 MQTT 订阅 topic 的最新采集状态，帮助运维人员快速判断各 topic 的消息是否正常流入系统。

入口：导航栏 **工具 → 消息**（`/tools/message-stream`）

> 仅当环境变量 `MQTT_TOPICS` 非空时，导航栏才显示"工具"分组。

---

## 2. 数据流

```text
MQTT Broker
  └─ apps/mqtt-subscriber          ← 订阅 MQTT topic，接收消息
       └─ @repo/services/loki/lokiPush
            └─ Loki               ← 以 stream label {topic, app, ...} 写入日志

apps/admin /tools/message-stream  ← 页面查询
  └─ @repo/services/tools/listMessageStreams
       └─ @repo/services/loki/queryRange
            └─ Loki               ← 按 topic label 查询最新一条日志
```

---

## 3. 模块说明

### 3.1 MQTT 订阅写入（`apps/mqtt-subscriber`）

每条消息以如下结构写入 Loki：

```
stream labels:
  topic      = <MQTT 订阅模式，如 "topic-test/+/123">
  app        = <KUBE_SERVICE 环境变量，默认 "mqtt-subcriber">
  namespace  = <KUBE_NAMESPACE 环境变量，默认 "cyclops">
  level      = "info"

log line (JSON):
  {
    "id":          <随机 UUID>,
    "source":      <实际收到的 MQTT topic，如 "topic-test/device1/123">,
    "collectedAt": <采集时间 ISO 字符串>,
    "data":        <原始 payload 解析后的对象>
  }
```

> **注意**：stream label `topic` 存储的是**订阅模式**（含 MQTT 通配符 `+` / `#`），而非实际 topic。

### 3.2 数据查询（`packages/services/tools/messages.ts`）

| 函数                                                  | 说明                                                                                                            |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `listMessageStreams(topics, namespace?, lookbackMs?)` | 并发查询每个 topic 最近 24h 的最新一条消息，返回 `MessageStream[]`；无消息记录的 topic 会被过滤，不出现在结果中 |
| `checkMessageStreams()`                               | 检查 `MQTT_TOPICS` 环境变量是否配置，用于控制导航路由可见性                                                     |

**LogQL 查询模板**：

```logql
{topic="<pattern>"}                          -- namespace 未传入时
{topic="<pattern>",namespace="<namespace>"}   -- namespace 传入时
```

参数：`limit=1`，`direction=backward`（取最新一条）。

`url.searchParams.set()` 会将 `+` 自动编码为 `%2B`，Loki 服务端正确解码，无需手动处理。

### 3.3 类型定义（`packages/services/tools/types.ts`）

```typescript
export type MessageStream = {
  name: string; // MQTT 订阅模式（即 topic pattern）
  latestAt: string; // 最近一条消息的采集时间（ISO 8601）
};
```

### 3.4 页面（`apps/admin/app/(authenticated)/tools/message-stream/page.tsx`）

Server Component，直接从 `env.MQTT_TOPICS` 解析订阅列表，并将 `env.NAMESPACE`（来自 `KUBE_NAMESPACE`）作为 namespace 参数传入 `listMessageStreams`，将结果传给 `MessageStreamTable`。

### 3.5 表格列定义（`data-table-columns.tsx`）

| 列           | 字段       | 说明                                                   |
| ------------ | ---------- | ------------------------------------------------------ |
| 名称         | `name`     | MQTT 订阅模式；表头带 `InfoIcon`，悬停显示 tooltip     |
| 最新采集时间 | `latestAt` | 格式化为 `ymdhms`；表头带 `InfoIcon`，悬停显示 tooltip |
| 操作         | —          | 行级操作按钮                                           |

---

## 4. 环境变量

| 变量             | 必填 | 说明                                                    | 示例                        |
| ---------------- | ---- | ------------------------------------------------------- | --------------------------- |
| `MQTT_TOPICS`    | 是   | 以 `;` 分隔的 MQTT 订阅模式列表                         | `topic-test/+/123;sensor/#` |
| `KUBE_NAMESPACE` | 否   | Kubernetes 命名空间，用于 Loki 查询过滤；默认 `cyclops` | `cyclops`                   |
