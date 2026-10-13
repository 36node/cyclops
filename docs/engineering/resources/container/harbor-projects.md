# Harbor 仓库列表页开发文档

## 概述

Harbor 仓库列表页，支持按名称和类型筛选，前端负责分页与过滤，数据通过后端代理 Harbor API 获取。

---

## 数据来源

### Harbor API

```
GET https://harbor-sh.haivivi.cn/api/v2.0/projects?page_size=100&with_detail=false&page=1
Authorization: Basic xxxxxxxxxxxxxxxxxxxx
```

**注意：** Harbor API `page_size` 最大为 100。目前只取100条即可。

### Cyclops 项目配置

仓库项目展示与操作会先读取 Cyclops 容器仓库配置：

```text
CYCLOPS_CONTAINER_REGISTRY_CONFIG_PATH=data/container-registry.config.json
```

默认开发路径为 `apps/admin/data/container-registry.config.json`。配置格式：

```json
{
  "projects": [
    {
      "name": "cyclops-test",
      "readonly": true
    }
  ]
}
```

| 字段 | 类型 | 说明 |
|------|------|------|
| `name` | `string` | 项目名称 |
| `readonly` | `boolean` | 是否只读，可选，默认为 `false`。`true` 时禁止对该项目执行任何写操作（删除 tag/artifact/仓库、推送镜像） |

Harbor 凭据决定后端账号能访问哪些项目，Cyclops 配置决定管理界面实际暴露哪些项目。项目列表会取两者交集；未配置项目的仓库、artifact、tag 读取返回空结果。面向页面的 tag 删除 action 会在项目未配置时返回错误，不会调用 Harbor；底层删除 helper 对未配置项目保持 no-op，避免绕过配置访问 Harbor。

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
