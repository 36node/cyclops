# 用 Docker 部署控制端（docker compose）

没有 K8s 时，可以在一台装了 Docker 的机器上用 docker compose 跑 cyclops 控制端的全部组件。镜像用 Docker Hub 上发布的版本（`36node/cyclops-admin`、`36node/cyclops-gateway`），不需要拉代码。

它和 helm 安装（[控制端手册](./control-plane.md)）的接线一致：有 EMQX，agent 能连上来，应用部署、读日志、录入 Secret 都能用。要高可用、多副本，或者已经有 K8s，用 helm 安装。

需要：Docker（带 compose 插件）和 openssl。

## 有哪些服务

| 服务 | 镜像 | 作用 | 对外端口 |
| --- | --- | --- | --- |
| `postgres` | `postgres:17` | 数据库，数据在卷 `postgres-data` | 不对外 |
| `redis` | `redis:7-alpine` | 缓存，数据在卷 `redis-data` | 不对外 |
| `db-push` | `36node/cyclops-admin` | 一次性任务：在 `/app/db` 执行 `node schema-push.mjs` 同步 schema（效果和 `prisma db push` 一样），成功后退出 | — |
| `web` | `36node/cyclops-admin` | 管理后台和部署 API，等 `db-push` 成功后才启动 | `3000`（`WEB_PORT`） |
| `emqx` | `emqx/emqx:5.8` | agent 的控制通道，认证和授权都回调 `web` | `8083`（`MQTT_WS_PORT`），MQTT over WebSocket |
| `gateway` | `36node/cyclops-gateway` | 可选（`--profile gateway`）：接收各集群 agent 转来的指标和日志 | `9096`（`GATEWAY_PORT`） |

## 部署

### 1. 写 compose.yaml

建一个目录（下面用 `cyclops/`），把这份内容存成 `cyclops/compose.yaml`：

```yaml
name: cyclops

x-admin-image: &admin-image 36node/cyclops-admin:${CYCLOPS_VERSION:-latest}

services:
  postgres:
    image: postgres:17
    environment:
      POSTGRES_DB: cyclops
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?先生成 .env}
    volumes:
      - postgres-data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD", "pg_isready", "-U", "postgres", "-d", "cyclops"]
      interval: 2s
      timeout: 3s
      retries: 30
    restart: unless-stopped

  redis:
    image: redis:7-alpine
    volumes:
      - redis-data:/data
    restart: unless-stopped

  # 同步数据库 schema，成功后退出；web 等它完成再启动
  db-push:
    image: *admin-image
    working_dir: /app/db
    command: ["node", "schema-push.mjs"]
    environment:
      DATABASE_URL: postgresql://postgres:${POSTGRES_PASSWORD}@postgres:5432/cyclops?schema=public
    depends_on:
      postgres:
        condition: service_healthy
    restart: "no"

  web:
    image: *admin-image
    environment:
      DATABASE_URL: postgresql://postgres:${POSTGRES_PASSWORD}@postgres:5432/cyclops?schema=public
      REDIS_URL: redis://redis:6379
      MQTT_BROKER_URL: mqtt://emqx:1883
      MQTT_USERNAME: cyclops
      MQTT_PASSWORD: ${MQTT_PASSWORD:?}
      MQTT_AUTH_HOOK_TOKEN: ${MQTT_AUTH_HOOK_TOKEN:?}
      CI_RUNNER_API_TOKEN: ${CI_RUNNER_API_TOKEN:?}
      CYCLOPS_DEPLOY_ENABLED: "true"
      CYCLOPS_AUTH_MODE: local
      LOCAL_USERNAME: admin
      LOCAL_PASSWORD: ${LOCAL_PASSWORD:?}
      STARGATE_JWT_SECRET: ${STARGATE_JWT_SECRET:?}
      PASSWORD_RSA_PRIVATE_KEY: ${PASSWORD_RSA_PRIVATE_KEY:?}
      # 监控页面查询的 Prometheus / Loki，没有时监控页面没有数据
      PROMETHEUS_ENDPOINT: ${PROMETHEUS_ENDPOINT:-http://prometheus:9090}
      LOKI_ENDPOINT: ${LOKI_ENDPOINT:-http://loki:3100}
    ports:
      - "${WEB_PORT:-3000}:3000"
    depends_on:
      db-push:
        condition: service_completed_successfully
      redis:
        condition: service_started
    restart: unless-stopped

  # agent 的控制通道。认证和授权都委托给 web：每个集群的 agent 用自己的凭证，只能收发自己集群的 topic
  emqx:
    image: emqx/emqx:5.8
    environment:
      EMQX_AUTHENTICATION: >-
        [{mechanism = password_based, backend = http, method = post,
        url = "http://web:3000/api/mqtt/auth",
        headers {"content-type" = "application/json", authorization = "Bearer ${MQTT_AUTH_HOOK_TOKEN}"},
        body {username = "$${username}", password = "$${password}"}}]
      EMQX_AUTHORIZATION__NO_MATCH: deny
      EMQX_AUTHORIZATION__SOURCES: >-
        [{type = http, method = post,
        url = "http://web:3000/api/mqtt/acl",
        headers {"content-type" = "application/json", authorization = "Bearer ${MQTT_AUTH_HOOK_TOKEN}"},
        body {username = "$${username}", topic = "$${topic}", action = "$${action}"}}]
      EMQX_AUTHORIZATION__CACHE__ENABLE: "false"
    ports:
      - "${MQTT_WS_PORT:-8083}:8083" # MQTT over WebSocket，给 agent 用
    restart: unless-stopped

  # 观测数据网关（可选）：各集群的 agent 把指标和日志发到这里，写入 Prometheus / Loki
  gateway:
    image: 36node/cyclops-gateway:${GATEWAY_VERSION:-latest}
    profiles: [gateway]
    environment:
      CYCLOPS_AUTH_URL: http://web:3000/api/mqtt/auth
      CYCLOPS_AUTH_TOKEN: ${MQTT_AUTH_HOOK_TOKEN}
      # 不写值：从 .env 读，没填就不设（gateway 只写填了的那一个）
      PROMETHEUS_REMOTE_WRITE_URL:
      LOKI_PUSH_URL:
    ports:
      - "${GATEWAY_PORT:-9096}:9096"
    depends_on:
      - web
    restart: unless-stopped

volumes:
  postgres-data:
  redis-data:
```

### 2. 生成 .env

compose 里没有任何默认密钥，`.env` 缺项时 `docker compose` 直接报错。在 `cyclops/` 目录下执行这段脚本，用 openssl 随机生成全部密钥：

```bash
random() { openssl rand -hex "$1"; }
# 登录页用它加密密码；写成一行，换行用 \n 表示（admin 读取时还原）
private_key="$(openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 2>/dev/null | awk '{printf "%s\\n", $0}')"
(umask 077 && cat > .env <<EOF
# 管理员账号 admin 的密码
LOCAL_PASSWORD=$(random 8)

POSTGRES_PASSWORD=$(random 16)
MQTT_PASSWORD=$(random 16)
MQTT_AUTH_HOOK_TOKEN=$(random 24)
CI_RUNNER_API_TOKEN=$(random 24)
STARGATE_JWT_SECRET=$(random 24)
PASSWORD_RSA_PRIVATE_KEY="$private_key"
EOF
)
```

**这段脚本只在第一次部署时执行。** 数据库密码在 PostgreSQL 初始化时写进了数据卷，之后重新生成 `.env` 会连不上旧数据库。`.env` 要和数据卷一起备份，不要提交到代码库。

### 3. 启动

```bash
docker compose up -d
docker compose ps          # db-push 应该是 exited (0)，其余 running
curl -s http://localhost:3000/health
```

启动后：

- 界面：`http://<本机>:3000`，账号 `admin`，密码是 `.env` 里的 `LOCAL_PASSWORD`。
- 全局 API token（登记集群、签发应用 token 用）是 `.env` 里的 `CI_RUNNER_API_TOKEN`。

## 配置

除了上面生成的密钥，这些变量也写在 `.env` 里，都可以不填：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `CYCLOPS_VERSION` | `latest` | `36node/cyclops-admin` 的版本，建议固定成具体版本 |
| `GATEWAY_VERSION` | `latest` | `36node/cyclops-gateway` 的版本 |
| `WEB_PORT`、`MQTT_WS_PORT`、`GATEWAY_PORT` | `3000`、`8083`、`9096` | 对外端口 |
| `PROMETHEUS_ENDPOINT`、`LOKI_ENDPOINT` | `http://prometheus:9090`、`http://loki:3100` | 监控页面查询的 Prometheus / Loki。compose 里不带这两个服务，接已有的；没有时监控页面没有数据 |
| `PROMETHEUS_REMOTE_WRITE_URL`、`LOKI_PUSH_URL` | 不设 | 启用 gateway 时，agent 转来的指标、日志写到哪里，例如 `http://prometheus:9090/api/v1/write`、`http://loki:3100/loki/api/v1/push` |

其余环境变量的含义见[安装总览](./installation.md)。

## 升级

改 `.env` 里的 `CYCLOPS_VERSION` 后执行 `docker compose up -d`。`db-push` 会用新镜像重新同步 schema，再启动新的 `web`。

schema 变更要删字段或删表时，`db-push` 不会执行、以失败退出，原因看 `docker compose logs db-push`。确认数据可以丢弃后：

```bash
docker compose run --rm db-push node schema-push.mjs --accept-data-loss
docker compose up -d
```

## 接入集群

agent 装在目标集群里，主动连这台机器的 EMQX（见 [agent 手册](./agent.md)）：

- MQTT 地址：`ws://<本机>:8083/mqtt`。对外提供时放在 HTTPS 反向代理后面，agent 用 `wss://<域名>/mqtt`。
- 启用了 gateway 时，agent 的 `gateway.url` 填 `http://<本机>:9096`（同样建议经 HTTPS 反向代理）。

## 观测数据网关（可选）

```bash
# .env 里填 PROMETHEUS_REMOTE_WRITE_URL、LOKI_PUSH_URL（至少一个）
docker compose --profile gateway up -d
```

Prometheus 要开 `--web.enable-remote-write-receiver`。数据怎么走见[观测数据通道](../architecture/deploy/observability.md)。

## 日志和排错

```bash
docker compose logs -f web
docker compose logs db-push
docker compose logs emqx
```

- `web` 刚启动时可能打印一次 `[mqtt] connection error`：EMQX 还没起来，会自动重连。确认 web 连上了：`docker compose exec emqx emqx ctl clients list` 里有 `username=cyclops` 的客户端。
- agent 连不上：看 `emqx` 的日志里认证回调的结果，确认 agent 用的是这个集群的凭证（见 [agent 手册](./agent.md)）。

## 数据

数据都在两个命名卷里：`postgres-data`、`redis-data`。`docker compose down` 不删卷，`docker compose down -v` 会连数据一起删掉。
