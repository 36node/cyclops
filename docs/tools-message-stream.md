# 工具 - 消息流

本文档记录消息流（Message Stream）功能的数据流、模块结构与关键设计决策。

## 1. 功能概述

消息流页面展示配置文件中声明的消息流（MQTT 订阅模式）的最新采集状态，帮助运维人员快速判断各消息流的消息是否正常流入系统。

入口：导航栏 **工具 → 消息**（`/tools/message-stream`）

> 仅当消息详情配置文件（`message-stream.config.json`）中存在至少一条 `streams` 时，导航栏才显示"工具"分组。

---

## 2. 数据流

```text
MQTT Broker
  └─ apps/mqtt-subscriber          ← 订阅 MQTT topic，接收消息
       └─ @repo/services/loki/lokiPush
            └─ Loki               ← 以 stream label {topic, app, ...} 写入日志

apps/admin /tools/message-stream  ← 页面查询
  └─ @repo/services/tools/listMessageStreams
       └─ 读取 message-stream.config.json 的 streams
       └─ @repo/services/loki/queryRange
            └─ Loki               ← 按 topic label 查询最新一条日志

apps/admin /tools/message-stream/<id>  ← 消息详情页查询（路由按配置 id）
  └─ @repo/services/tools/getMessageStreamConfigById   ← 按 id 查配置取 topic
  └─ @repo/services/tools/listMessages
       └─ @repo/services/loki/queryRange
            └─ Loki               ← 按 topic label 查询最近消息列表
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

| 函数                                            | 说明                                                                                                                              |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `listMessageStreams(namespace?, lookbackMs?)`   | 读取配置文件 `streams`，并发查询每个 topic 最近 24h 的最新一条消息，返回 `MessageStream[]`（含 `id`）；无消息记录的消息流会被过滤 |
| `listMessages(topic, namespace?, opts?)`        | 查询某个 topic 最近 24h 的消息详情，返回 `Message[]`，按 `collectedAt` 倒序排列                                                    |
| `getMessageStreamConfigById(id)`                | 按配置项 `id` 查找消息流配置，返回 `MessageStreamConfig \| null`                                                                   |
| `checkMessageStreams()`                         | 检查配置文件 `streams` 是否非空（异步），用于控制导航路由可见性                                                                    |

**LogQL 查询模板**：

```logql
{topic="<pattern>"}                          -- namespace 未传入时
{topic="<pattern>",namespace="<namespace>"}   -- namespace 传入时
```

列表查询参数：`limit=1`，`direction=backward`（取最新一条）。

详情查询默认参数：`limit=1000`，`direction=backward`，服务层会在解析后按 `collectedAt` 倒序返回。

LogQL label value 会转义 `\` 和 `"`；`url.searchParams.set()` 会将 `+` 自动编码为 `%2B`，Loki 服务端正确解码，无需手动处理。

### 3.3 类型定义（`packages/services/tools/types.ts`）

```typescript
export type MessageStream = {
  id: string; // 配置项 id，用于详情页路由
  name: string; // 展示名（配置 name，缺省回退为 topic）
  latestAt: string; // 最近一条消息的采集时间（ISO 8601）
};

export type Message = {
  id: string;
  source: string; // 实际命中的 MQTT topic
  collectedAt: string; // 采集时间（ISO 8601）
  data: unknown; // 原始 payload 解析值
};
```

### 3.4 页面（`apps/admin/app/(authenticated)/tools/message-stream/page.tsx`）

Server Component，将 `env.NAMESPACE`（来自 `KUBE_NAMESPACE`）作为 namespace 参数传入 `listMessageStreams`（订阅列表由配置文件 `streams` 提供），将结果传给 `MessageStreamTable`。

### 3.5 表格列定义（`data-table-columns.tsx`）

| 列           | 字段       | 说明                                                          |
| ------------ | ---------- | ------------------------------------------------------------- |
| 名称         | `name`     | 配置 `name`（缺省回退为 topic）；表头带 `InfoIcon`，悬停 tooltip |
| 最新采集时间 | `latestAt` | 格式化为 `ymdhms`；表头带 `InfoIcon`，悬停显示 tooltip        |
| 操作         | —          | 行级操作按钮；链接按配置 `id` 跳转详情页                       |

### 3.6 消息详情页（`/tools/message-stream/<id>`）

从列表页点击"查看消息详情"进入详情页。路由使用配置项 `id`（普通单段动态路由 `[id]`，Next.js 自动解码），不再使用含 MQTT 通配符的 topic 作为 URL，从根本上规避了 catch-all 段对 `+` / `#` 的编码问题。页面侧用 `getMessageStreamConfigById(id)` 取配置（取不到则 `notFound()`），再用配置中的 `topic` 查询消息。

详情页展示列：

| 列             | 来源                     | 说明                                                       |
| -------------- | ------------------------ | ---------------------------------------------------------- |
| ID             | Loki log line `id`       | 消息采集记录 ID                                            |
| 来源地址       | Loki log line `source`   | 实际命中的 MQTT topic                                      |
| 关键业务字段   | `message-stream.config`  | 按配置动态生成，可配置是否参与搜索                        |
| Payload摘要    | `summaryFields` / `data` | 末尾追加 `...`，悬停展示格式化后的完整 JSON payload        |
| 采集时间       | `collectedAt`            | 格式化为 `ymdhms`                                          |

> 单元格内容默认完整单行展示（`whitespace-nowrap`），超出表格宽度时在表格卡片内横向滚动，不再截断省略。

搜索框只在存在 `searchable: true` 的关键业务字段时显示，搜索为客户端全局模糊匹配，多字段按 OR 逻辑命中。

### 3.7 消息详情配置（`apps/admin/data/message-stream.config.json`）

消息详情使用独立配置文件，不复用也不修改应用配置文件。默认路径为 `data/message-stream.config.json`；在 monorepo 根目录运行时会回退读取 `apps/admin/data/message-stream.config.json`。如需自定义路径，可配置 `CYCLOPS_MESSAGE_STREAM_CONFIG_PATH`。

```json
{
  "streams": [
    {
      "id": "example",
      "topic": "topic-test/+/123",
      "name": "消息流示例",
      "keyFields": [
        { "label": "业务 ID", "path": "id", "searchable": true },
        { "label": "状态", "path": "status", "searchable": true }
      ],
      "summaryFields": ["type", "message"]
    }
  ]
}
```

- `id`：消息流唯一标识，作为详情页路由段（建议使用 URL 安全的 slug），跨配置项唯一。
- `topic`：MQTT 订阅模式（需与 subscriber 实际订阅的 topic pattern 一致），跨配置项唯一。
- `name`：详情页标题显示名，缺省时回退为 topic。
- `keyFields`：动态关键业务字段列；同一 topic 下 `path` 必须唯一。
- `path`：从 `data` 中读取值的点路径，例如 `order.id`。
- `searchable`：是否参与详情页搜索，默认 `false`。
- `summaryFields`：用于 Payload 摘要的字段路径；未配置时展示整个 `data`。

---

## 4. 环境变量

| 变量                                | 必填 | 说明                                                             | 示例                                  |
| ----------------------------------- | ---- | ---------------------------------------------------------------- | ------------------------------------- |
| `KUBE_NAMESPACE`                    | 否   | Kubernetes 命名空间，用于 Loki 查询过滤；默认 `cyclops`          | `cyclops`                             |
| `CYCLOPS_MESSAGE_STREAM_CONFIG_PATH` | 否   | 消息详情独立配置文件路径；默认 `data/message-stream.config.json` | `data/message-stream.config.json`     |

> admin 端不再使用 `MQTT_TOPICS`：消息流列表与详情均以 `message-stream.config.json` 的 `streams` 为准。`MQTT_TOPICS` 仅 `apps/mqtt-subscriber` 仍需配置（决定实际订阅哪些 topic）。
