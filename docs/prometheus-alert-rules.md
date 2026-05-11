# Prometheus 报警列表页开发文档

## 概述

Prometheus 报警列表页，支持按名称和状态筛选，前端负责分页与过滤，数据通过后端代理 Prometheus API 获取。

---

## 数据来源

### Prometheus API

```
GET {PROMETHEUS_ENDPOINT}/api/v1/rules
```

**注意：** 目前只展示 `type=alerting` 的 rules，并排除 `severity=none` 的 rules，例如 Watchdog、InfoInhibitor。

---

## 字段映射

| 前端字段     | Prometheus 字段               | 说明                                                  |
| ------------ | ----------------------------- | ----------------------------------------------------- |
| `name`       | `rule.name`                   | 报警规则名称                                          |
| `status`     | `rule.state`                  | `firing` → `告警中`；`pending` → `判定中`；其他 → `正常` |
| `content`    | `rule.annotations.summary`    | 报警内容                                              |
| `occurredAt` | `rule.alerts[].activeAt`      | 取当前 rule 下所有 alerts 的最早发生时间；无 alerts 显示 `--` |

---

## 前端设计

### 数据加载策略

前端一次性加载全部报警规则，在客户端做筛选和分页，避免多次请求。

```
初始化 → 请求 /api/v1/rules → 过滤 alerting rules → 排除 severity=none → 根据筛选条件过滤 → 分页展示
```

### 筛选条件

| 筛选项   | 字段     | 类型                               |
| -------- | -------- | ---------------------------------- |
| 名称搜索 | `name`   | 模糊匹配（contains，大小写不敏感） |
| 状态筛选 | `status` | 枚举：`告警中` / `判定中` / `正常` |
