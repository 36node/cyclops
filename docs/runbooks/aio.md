# AIO (All-in-One) 容器

> **注意（2026-12-05）**：`runner`、镜像推送任务、BullMQ 队列和控制端的 Harbor 配置已经删除（[ADR-0005](../adr/0005-no-built-in-registry.md)）。本文里提到 runner、`SHARE_PATH`、`HARBOR_*`、「资源 - 仓库」的段落是历史内容，还没有重写。

> **注意（2026-11）**：应用部署已改为「`.cyclops/` 声明 + 集群 agent」（[ADR-0002](../adr/0002-declarative-deploy-with-agents.md)、[应用部署](../architecture/deploy/overview.md)、[agent 手册](./agent.md)）。本文里关于 runner 执行 playbook、cluster 镜像、kubeconfig / vault、应用配置和 webhook 的内容描述的是已删除的旧链路，尚未改写。

## 概述

AIO 将 Cyclops 平台所需的核心服务打包进**单一 Docker 镜像**，通过 runit 管理多进程，实现开箱即用的一键部署。

### 镜像内包含

| 服务             | 来源                | 端口           |
| ---------------- | ------------------- | -------------- |
| PostgreSQL       | 官方源安装 (Debian) | 127.0.0.1:5432 |
| Redis            | 官方源安装 (Debian) | 127.0.0.1:6379 |
| Admin (Next.js)  | `apps/admin`        | 3000           |
| Runner           | `apps/runner`       | 内部           |
| runit supervisor | 官方源安装          | —              |

---

## 架构

```
┌──────────────────────────────────────────────────────┐
│                    AIO 容器                           │
│                                                      │
│  runsvdir (PID 1)                                    │
│  ┌──────────┬──────────┬──────────┬──────────┐      │
│  │ postgres │  redis   │  admin   │  runner  │      │
│  │   :5432  │  :6379   │  :3000   │          │      │
│  └──────────┴──────────┴──────────┴──────────┘      │
│         ▲          ▲          ▲          ▲           │
│         └──────────┴──────────┴──────────┘           │
│                   source /etc/cyclops/env            │
└──────────────────────────────────────────────────────┘
```

---

## 启动流程

```mermaid
sequenceDiagram
    participant E as entrypoint.sh
    participant C as config-loader
    participant P as PostgreSQL
    participant D as Prisma
    participant R as runit

    E->>C: ① node /app/aio/dist/index.js
    C->>C: 读取 /etc/cyclops/cyclops.yaml
    C->>C: 应用 CYCLOPS_* 环境变量覆盖
    C-->>E: 生成 /etc/cyclops/env

    E->>E: ② 过滤已存在的环境变量
    E->>E: source 过滤后的 /etc/cyclops/env

    alt CYCLOPS_DATABASE_EMBEDDED != false
        E->>P: ③ pg_ctl initdb + start
        E->>P: ④ 轮询 pg_isready (最多30s)
        E->>D: ⑤ prisma db push (迁移)
        opt SEED_APPLICATIONS_ENABLED=true
            E->>D: ⑥ upsert 应用数据
        end
        E->>P: ⑦ pg_ctl stop (交接给 runit)
    end

    E->>E: ⑧ 按需删除 /etc/service/postgres|redis
    E->>R: ⑨ exec runsvdir /etc/service
```

### 各步骤详解

#### ① 配置加载 (`apps/aio/src/`)

| 文件               | 职责                                       |
| ------------------ | ------------------------------------------ |
| `config-schema.ts` | Zod schema，定义所有配置项的类型和默认值   |
| `config.ts`        | 读取 YAML → 应用 `CYCLOPS_*` 环境变量覆盖  |
| `env.ts`           | 将配置对象转换为 `export KEY='VALUE'` 格式 |
| `index.ts`         | 入口：加载配置 → 写入 `/etc/cyclops/env`   |

**环境变量覆盖规则**：使用双下划线分隔层级，例如 `CYCLOPS_AUTH__LOCAL__PASSWORD=xxx` → 设置 `auth.local.password`。

#### ② 环境变量优先级

docker 注入 (`docker run -e` / docker-compose `environment`) > YAML 配置文件。

入口脚本会逐行解析 `/etc/cyclops/env`，跳过已在当前环境中存在的变量，并用过滤后的版本覆盖原文件，确保 runit 子服务也遵循此优先级。

#### ③-④ PostgreSQL 初始化

- 使用信任认证（`trust`），容器内无需密码
- `shared_buffers` 默认 128MB，`max_connections` 默认 20
- 启动后轮询 `pg_isready` 最多 30 秒

#### ⑤ 数据库迁移

```bash
DATABASE_URL="..." prisma db push
```

自动创建数据库（如果不存在），同步 Prisma schema。

#### ⑥ 种子数据（可选）

通过 `SEED_APPLICATIONS_ENABLED=true` 启用，从 JSON 配置中读取应用列表，通过 Prisma `upsert` 写入 `application` 表。

#### ⑦ 进程交接

entrypoint 手动启动 PG 仅用于迁移，完成后 `pg_ctl stop`，由 runit 重新启动以获得进程监督（自动重启）能力。

#### ⑧ 动态启/禁服务

| 环境变量                    | 值为 `false` 时              |
| --------------------------- | ---------------------------- |
| `CYCLOPS_DATABASE_EMBEDDED` | 删除 `/etc/service/postgres` |
| `CYCLOPS_REDIS_EMBEDDED`    | 删除 `/etc/service/redis`    |

#### ⑨ runit 监督器

`exec runsvdir /etc/service` 替换当前进程为 PID 1，管理所有子服务生命周期。任一子进程退出会自动重启。

---

## 配置方式

### 方式一：YAML 配置文件

挂载到 `/etc/cyclops/cyclops.yaml`：

```yaml
server:
  port: 3000
  hostname: 0.0.0.0 # 仅用于记录；admin 始终绑定 0.0.0.0（HOSTNAME 为 bash 保留变量）

auth:
  mode: local # local | stargate
  local:
    username: admin
    password: change-me

database:
  embedded: true
  url: postgresql://postgres:123456@127.0.0.1:5432/cyclops-local?schema=public

redis:
  embedded: true
  url: redis://127.0.0.1:6379

harbor:
  endpoint: https://harbor.36node.com/api/v2.0
  host: harbor.36node.com
  username: ""
  password: ""

admin:
  containerRegistryConfigPath: /etc/cyclops/container-registry.config.json
  uploadSizeLimit: 100mb

observability:
  prometheus:
    endpoint: ""
  loki:
    endpoint: ""

seed:
  applications:
    enabled: false
    configPath: /etc/cyclops/app.config.json

runner:
  ansible:
    executor: container # container | local

kubernetes:
  kubeconfigPath: ""
```

### 方式二：环境变量覆盖

所有 YAML 配置项均可通过 `CYCLOPS_*` 环境变量覆盖：

```bash
# docker run
docker run -e CYCLOPS_AUTH__LOCAL__PASSWORD=mypass ...

# docker compose
environment:
  - CYCLOPS_AUTH__LOCAL__PASSWORD=mypass
  - CYCLOPS_DATABASE__EMBEDDED=false
  - CYCLOPS_DATABASE__URL=postgresql://user:pass@host:5432/mydb
```

---

## 资源分配

### 容器级别

```yaml
# docker-compose
deploy:
  resources:
    limits:
      cpus: "4"
      memory: "4g"
    reservations:
      cpus: "2"
      memory: "2g"
```

### 进程自动调整

| 进程       | 自动调整项        | 公式            | 默认值 |
| ---------- | ----------------- | --------------- | ------ |
| PostgreSQL | `shared_buffers`  | cgroup 内存 / 4 | 128MB  |
| PostgreSQL | `max_connections` | 固定            | 20     |
| Redis      | `maxmemory`       | cgroup 内存 / 8 | 64MB   |

> CPU 无内部分配，依赖 Docker `--cpus` 统一限制。

---

## Docker Compose 部署

创建 `docker-compose.aio.yaml`：

```yaml
services:
  aio:
    image: harbor.36node.com/cyclops/aio:latest
    container_name: cyclops-aio
    ports:
      - "3000:3000"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - ./cyclops.yaml:/etc/cyclops/cyclops.yaml:ro
      - ./data:/var/lib/cyclops/data
    environment:
      - LOCAL_PASSWORD=${LOCAL_PASSWORD:-change-me}
    deploy:
      resources:
        limits:
          cpus: "4"
          memory: "4g"
        reservations:
          cpus: "2"
          memory: "2g"
    restart: unless-stopped
```

```bash
# 启动
docker compose -f infra/docker/compose.aio.yaml up -d

# 查看日志
docker logs -f cyclops-aio

# 停止
docker compose -f docker-compose.aio.yaml down
```

---

## 本地构建与测试

### 构建镜像

```bash
# 先构建依赖
pnpm turbo build:aio

# 构建 AIO 镜像
docker build -f apps/aio/Dockerfile -t cyclops-aio:test .
```

### 使用 docker-compose 测试

```bash
# 准备数据目录
mkdir -p /root/data && chmod 777 /root/data

# 启动
docker compose -f infra/docker/compose.aio.yaml up -d
```

### 验证脚本

使用 `apps/aio/verify.sh` 进行一键验证：

```bash
bash apps/aio/verify.sh
```

检查项：

1. 容器运行状态
2. 进程（postgres、redis、node、runsvdir）
3. PostgreSQL 连接 (`pg_isready`)
4. Redis 连接 (`redis-cli ping`)
5. Admin 健康检查 (`curl /health`)
6. runit 服务状态

### 常见验证命令

```bash
# 查看启动日志
docker logs cyclops-aio

# 进入容器
docker exec -it cyclops-aio bash

# 查看 runit 服务状态
docker exec cyclops-aio bash -c 'for d in /etc/service/*; do sv status "$d"; done'

# 测试 Admin 登录
curl -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"change-me"}'

# 查看数据库
docker exec cyclops-aio psql -U postgres -d cyclops-local -c '\dt'
```

### 测试环境变量覆盖

```bash
# 验证 docker 注入优先于 YAML
docker compose -f infra/docker/compose.aio.yaml up -d
docker exec cyclops-aio bash -c 'source /etc/cyclops/env && echo $LOCAL_PASSWORD'
# 应输出 docker-compose 设置的值（而非 YAML 中的值）

# 验证 CYCLOPS_* 覆盖 YAML
docker run --rm \
  -e CYCLOPS_AUTH__LOCAL__PASSWORD=override-test \
  -v $(pwd)/apps/aio/mini-config.yaml:/etc/cyclops/cyclops.yaml:ro \
  cyclops-aio:test \
  bash -c 'node /app/aio/dist/index.js && cat /etc/cyclops/env | grep LOCAL_PASSWORD'
```

---

## 日志

各服务日志位于容器内：

```
/var/log/cyclops/
├── postgres/
│   └── current          # PostgreSQL 运行日志
├── redis/
│   └── current          # Redis 运行日志
├── admin/
│   └── current          # Admin (Next.js) 日志
└── runner/
    └── current          # Runner 日志
```

runit 使用 `svlogd` 管理日志，自动轮转。

---

## CI/CD

### CI 构建规则

| 触发事件                          | AIO 是否构建镜像                        |
| --------------------------------- | --------------------------------------- |
| Push to `main`                    | ✅ 构建并推送                           |
| PR to `main`                      | ❌ 跳过                                 |
| PR to `milestone/*` / `release/*` | ❌ 跳过                                 |
| Release please 发布               | ✅ 构建并推送（含 semver tag + latest） |

AIO 镜像体积较大，仅在 main 分支 push 和正式 release 时构建。指纹缓存机制（`docker-image-fingerprint.sh`）确保仅在依赖变更时重新构建。
