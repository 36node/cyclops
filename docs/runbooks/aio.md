# AIO (All-in-One) 容器

AIO 把 admin、PostgreSQL、Redis 打进一个镜像，用 runit 管理多个进程，`docker run` 一条命令就能起来。

**它只用来看监控。** 镜像里没有 MQTT broker，也没有 agent，所以启动时固定写入 `CYCLOPS_DEPLOY_ENABLED=false`：admin 不连 broker，也不列出登记的集群，经 agent 做的事（应用部署、读日志、录入 Secret）都做不了。要用这些功能，按[安装总览](./installation.md)用 helm 安装控制端。aio 的去留还没有定（见 [ADR-0002](../adr/0002-declarative-deploy-with-agents.md)）。

## 镜像里有什么

| 服务 | 来源 | 监听 |
| --- | --- | --- |
| PostgreSQL | Debian 官方源 | 127.0.0.1:5432 |
| Redis | Debian 官方源 | 127.0.0.1:6379 |
| admin（Next.js） | `apps/admin` | 0.0.0.0:3000 |
| runit | Debian 官方源 | — |

另外带了 `packages/db` 和 prisma CLI，用来在启动时同步数据库 schema。

```text
┌─────────────────────────────────────────┐
│                AIO 容器                  │
│                                         │
│  runsvdir (PID 1)                       │
│  ┌──────────┬──────────┬──────────┐     │
│  │ postgres │  redis   │  admin   │     │
│  │  :5432   │  :6379   │  :3000   │     │
│  └──────────┴──────────┴──────────┘     │
│        每个服务启动前                     │
│        source /etc/cyclops/env          │
└─────────────────────────────────────────┘
```

## 启动流程

入口是 `apps/aio/docker-entrypoint.sh`：

1. **生成环境变量文件**：`node /app/aio/dist/index.js` 读 `/etc/cyclops/cyclops.yaml`（没有就用默认值），套上 `CYCLOPS_*` 环境变量的覆盖，写出 `/etc/cyclops/env`。
2. **让容器的环境变量优先**：逐行检查 `/etc/cyclops/env`，容器里已经有的变量（`docker run -e`、compose 的 `environment`）从文件里去掉，再用过滤后的文件覆盖原文件。这样 runit 启动的各个服务也遵循同样的优先级。
3. **初始化并启动 PostgreSQL**（`database.embedded` 不是 `false` 时）：数据目录是空的就 `initdb`，本机连接免密码（`trust`），然后启动并等 `pg_isready`，最多 30 秒。
4. **同步 schema**：库不存在就创建，然后执行 `prisma db push`。
5. **把 PostgreSQL 交给 runit**：停掉刚才手工启动的实例。
6. **去掉不需要的服务**：`database.embedded: false` 时删掉 `/etc/service/postgres`，`redis.embedded: false` 时删掉 `/etc/service/redis`。
7. **启动 runit**：`exec runsvdir /etc/service`，它成为 PID 1，子进程退出会被自动拉起。

用外部数据库（`database.embedded: false`）时第 3～5 步都跳过，**schema 不会自动同步**，要自己对外部库执行 `prisma db push`。

配置加载的代码在 `apps/aio/src/`：

| 文件 | 职责 |
| --- | --- |
| `config-schema.ts` | Zod schema：有哪些配置项、类型和默认值 |
| `config.ts` | 读 YAML，套上 `CYCLOPS_*` 环境变量的覆盖 |
| `env.ts` | 把配置转成 `export KEY=VALUE` |
| `index.ts` | 入口：加载配置，写 `/etc/cyclops/env` |

## 配置

### YAML 配置文件

挂载到 `/etc/cyclops/cyclops.yaml`。下面是全部配置项和默认值：

```yaml
server:
  port: 3000

auth:
  mode: local # local | stargate
  local:
    username: admin
    password: change-me # 一定要改
  # mode 是 stargate 时填：
  # stargate:
  #   endpoint: https://...
  #   apiKey: ...
  #   jwtSecret: ...
  #   jwtPublicKey: ...   # 可选

database:
  embedded: true
  url: postgresql://postgres:123456@127.0.0.1:5432/cyclops-local?schema=public

redis:
  embedded: true
  url: redis://127.0.0.1:6379

observability:
  prometheus:
    endpoint: "" # 监控页面查询的 Prometheus
    timeoutMs: 5000
  loki:
    endpoint: ""
    timeoutMs: 15000
    # basicAuth: user:pass

security:
  passwordRsa: # 登录时加密密码用的 RSA 密钥，不填用内置的开发密钥
    privateKeyPath: ""
    publicKeyPath: ""
    # privateKey: ...
    # publicKey: ...
```

旧配置文件里的 `harbor`、`admin`、`seed`、`runner`、`kubernetes`、`queue` 段已经不用了：留着不会报错，会被忽略。

Prometheus 里要有哪些指标见[安装总览](./installation.md)的「指标要求」。`loki` 目前没有页面用到。

### 环境变量覆盖

YAML 里的项可以用 `CYCLOPS_` 开头的环境变量覆盖，层级之间用**两个下划线**分隔：

```bash
docker run -e CYCLOPS_AUTH__LOCAL__PASSWORD=mypass ...
```

```yaml
environment:
  - CYCLOPS_AUTH__LOCAL__PASSWORD=mypass
  - CYCLOPS_DATABASE__URL=postgresql://user:pass@host:5432/mydb
  - CYCLOPS_OBSERVABILITY__PROMETHEUS__ENDPOINT=http://prometheus:9090
```

按代码，这种写法只对**字符串类型、名字全小写**的项有效（`auth.mode`、`auth.local.*`、`database.url`、`redis.url`、两个 `endpoint`，以及 `server.port`）：

- 变量名会整个转成小写再去找配置项，所以 `timeoutMs`、`passwordRsa`、`apiKey` 这些带大写字母的项覆盖不到，要写在 YAML 里。
- 值是原样的字符串，`CYCLOPS_DATABASE__EMBEDDED=false` 过不了布尔类型的校验，容器会启动失败。要关掉内置的 PostgreSQL 或 Redis，在 YAML 里写 `embedded: false`。

也可以直接设 admin 认的变量名（如 `LOCAL_PASSWORD`、`PROMETHEUS_ENDPOINT`、`DATABASE_URL`）。优先级从高到低：容器里直接设的 admin 变量 > `CYCLOPS_*` 覆盖 > YAML 文件 > 默认值。

## 资源

容器的限额在 compose 里设：

```yaml
deploy:
  resources:
    limits:
      cpus: "4"
      memory: "4g"
    reservations:
      cpus: "2"
      memory: "2g"
```

容器里的进程按 cgroup 的内存限额调整自己：

| 进程 | 参数 | 取值 | 读不到限额时 |
| --- | --- | --- | --- |
| PostgreSQL | `shared_buffers` | 内存限额 / 4 | 128MB |
| PostgreSQL | `max_connections` | 固定 20 | 20 |
| Redis | `maxmemory` | 内存限额 / 8 | 64MB |

Redis 不落盘（没有 RDB 和 AOF），重启后是空的。CPU 没有做内部分配，由容器的限额统一管。

## 用 Docker Compose 运行

仓库里的 `infra/docker/compose.aio.yaml`：

```yaml
name: cyclops
services:
  aio:
    image: harbor.36node.com/cyclops/aio:latest
    container_name: cyclops-aio
    ports:
      - "3000:3000"
    volumes:
      - ../../apps/aio/mini-config.yaml:/etc/cyclops/cyclops.yaml:ro
      - cyclops-aio-data:/var/lib/cyclops/data
    restart: unless-stopped

volumes:
  cyclops-aio-data:
```

数据（PostgreSQL 的数据目录）在 `/var/lib/cyclops/data` 下，挂卷才能在重建容器后保留。在仓库根目录执行：

```bash
docker compose -f infra/docker/compose.aio.yaml up -d
```

```bash
docker logs -f cyclops-aio
```

```bash
docker compose -f infra/docker/compose.aio.yaml down
```

## 本地构建和验证

构建镜像（先出 admin 的 standalone 产物和 aio 的配置加载器，再打镜像）：

```bash
pnpm build:aio
```

```bash
docker build -f apps/aio/Dockerfile -t cyclops-aio:test .
```

容器起来后一键检查：

```bash
bash apps/aio/verify.sh
```

它依次看：容器状态、进程（postgres、redis、node、runsv）、PostgreSQL（`pg_isready`）、Redis（`redis-cli ping`）、admin 的 `/health`、runit 各服务的状态。

常用的手工检查：

```bash
docker exec cyclops-aio bash -c 'for d in /etc/service/*; do sv status "$d"; done'
```

```bash
docker exec cyclops-aio psql -U postgres -d cyclops-local -c '\dt'
```

验证 `CYCLOPS_*` 覆盖了 YAML（只跑配置加载器，不启动服务）：

```bash
docker run --rm --entrypoint bash \
  -e CYCLOPS_AUTH__LOCAL__PASSWORD=override-test \
  -v "$(pwd)/apps/aio/mini-config.yaml:/etc/cyclops/cyclops.yaml:ro" \
  cyclops-aio:test \
  -c 'node /app/aio/dist/index.js && grep LOCAL_PASSWORD /etc/cyclops/env'
```

## 日志

各服务的标准输出由 runit 的 `svlogd` 写到容器里，自动轮转：

```text
/var/log/cyclops/
├── postgres/current
├── redis/current
└── admin/current
```

入口脚本的输出在 `docker logs` 里；排查某个服务时先看上面的文件。

## 镜像什么时候构建

CI（`ci.yml`）不构建 aio。只有 release-please 发了 aio 的版本时，`release.yml` 才构建并推送 `harbor.36node.com/cyclops/aio:<版本>` 和 `:latest`，见[发版](./release.md)。
