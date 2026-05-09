# Harbor 仓库列表页开发文档

## 概述

Harbor 仓库列表页，支持按名称和类型筛选，前端负责分页与过滤，数据通过后端代理 Harbor API 获取。

---

## 数据来源

### Harbor API

```
GET https://harbor.36node.com/api/v2.0/projects?page_size=100&with_detail=false&page=1
Authorization: Basic Y2hlbmNoZW46bGt2al5kZktzOGQhYWY9
```

**注意：** Harbor API `page_size` 最大为 100。目前只取100条即可。

---

## 字段映射

| 前端字段    | Harbor 字段     | 说明                                                             |
| ----------- | --------------- | ---------------------------------------------------------------- |
| `name`      | `name`          | 项目名称                                                         |
| `type`      | `registry_id`   | 存在 → `Proxy cache`（镜像代理）；不存在 → `Project`（普通项目） |
| `repoCount` | `repo_count`    | 镜像数量                                                         |
| `createdAt` | `creation_time` | 创建时间（ISO 8601）                                             |

---

## 前端设计

### 数据加载策略

前端一次性加载全部数据，在客户端做筛选和分页，避免多次请求。

```
初始化 → 请求 /api/harbor/projects → 根据筛选条件过滤 → 分页展示
```

### 筛选条件

| 筛选项   | 字段   | 类型                                     |
| -------- | ------ | ---------------------------------------- |
| 名称搜索 | `name` | 模糊匹配（contains，大小写不敏感）       |
| 类型筛选 | `type` | 枚举：`全部` / `Project` / `Proxy cache` |
