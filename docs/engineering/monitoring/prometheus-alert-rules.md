# Prometheus 报警列表页、详情页开发文档

## 报警列表页

Prometheus 报警列表页，支持按名称和状态筛选，前端负责分页与过滤，数据通过后端代理 Prometheus API 获取。

---

### 数据来源

```
GET {PROMETHEUS_ENDPOINT}/api/v1/rules
```

**注意：** 目前只展示 `type=alerting` 的 rules，并排除 `severity=none` 的 rules，例如 Watchdog、InfoInhibitor。

---

### 字段映射

| 前端字段     | Prometheus 字段            | 说明                                                          |
| ------------ | -------------------------- | ------------------------------------------------------------- |
| `name`       | `rule.name`                | 报警规则名称                                                  |
| `status`     | `rule.state`               | `firing` → `告警中`；`pending` → `判定中`；其他 → `正常`      |
| `content`    | `rule.annotations.summary` | 报警内容                                                      |
| `occurredAt` | `rule.alerts[].activeAt`   | 取当前 rule 下所有 alerts 的最早发生时间；无 alerts 显示 `--` |

---

### 前端设计

#### 数据加载策略

前端一次性加载全部报警规则，在客户端做筛选和分页，避免多次请求。

```
初始化 → 请求 /api/v1/rules → 过滤 alerting rules → 排除 severity=none → 根据筛选条件过滤 → 分页展示
```

#### 筛选条件

| 筛选项   | 字段     | 类型                               |
| -------- | -------- | ---------------------------------- |
| 名称搜索 | `name`   | 模糊匹配（contains，大小写不敏感） |
| 状态筛选 | `status` | 枚举：`告警中` / `判定中` / `正常` |

#### 跳转详情

列表中处于 `告警中` 或 `判定中` 状态的规则名称会渲染为 `DetailLink`，点击跳转至对应详情页 `/monitoring/alerts/[ruleId]`。正常状态的规则不显示链接。

`ruleId` 由 `groupName:ruleName` 经 `encodeURIComponent` 编码后拼接而成，对应 `AlertRule.id` 字段。

---

## 报警详情页

### 数据来源

详情页展示的是该规则当前**正在触发的 alert 实例**，复用列表页的 `GET /api/v1/rules` 响应

```
fetchRules()
  ├── listAlertRules()                    → 列表页（AlertRule[]）
  └── listAlerts(groupName, ruleName)    → 详情页（Alert[]，按 group.name + rule.name 双重过滤）
```

详情页路由参数 `ruleId` 解码方式：

```ts
const [groupName, ruleName] = decodeURIComponent(ruleId).split(":");
```

### 字段映射（Alert 实例）

| 前端字段     | Prometheus 字段                 | 说明                                      |
| ------------ | ------------------------------- | ----------------------------------------- |
| `id`         | `alert.labels`（MD5 hash）      | 由所有 label 键值对排序后 hash 生成       |
| `name`       | `alert.labels.alertname`        | 报警名称                                  |
| `status`     | `alert.state`                   | `firing` → `告警中`；`pending` → `判定中` |
| `content`    | `alert.annotations.description` | 报警描述                                  |
| `occurredAt` | `alert.activeAt`                | 告警发生时间                              |

### 详情页展示列

| 列       | 字段         | 说明                     |
| -------- | ------------ | ------------------------ |
| 名称     | `name`       | alert 实例的 alertname   |
| 状态     | `status`     | 带色点的状态标签         |
| 内容     | `content`    | 可截断文本，支持搜索过滤 |
| 发生时间 | `occurredAt` | 右对齐，等宽数字         |
