# AIO 单机部署（docker compose）

在一台装了 Docker 的机器上跑 cyclops 控制端的全部组件，不需要 K8s。配置在 `infra/docker/aio/`，镜像用 Docker Hub 上发布的版本（`36node/cyclops-admin`、`36node/cyclops-gateway`）。

它和 helm 安装（[控制端手册](./control-plane.md)）的接线一致：有 EMQX，agent 能连上来，应用部署、读日志、录入 Secret 都能用。以前的 aio 是把 admin、PostgreSQL、Redis 塞进一个镜像，没有 MQTT broker，这些功能都用不了；那个镜像已经不再发布，原因见 [ADR-0007](../adr/0007-release-artifacts.md)。

要高可用、多副本，或者已经有 K8s，用 helm 安装。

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

```bash
cd infra/docker/aio
./init-env.sh > .env
docker compose up -d
```

`init-env.sh` 用 openssl 随机生成全部密钥（数据库密码、MQTT 密码、EMQX 回调 token、全局 API token、管理员密码、登录页加密密码用的 RSA 私钥），写成 `.env`。compose 里没有任何默认密钥，`.env` 缺项时 `docker compose` 直接报错。

**`init-env.sh` 只在第一次部署时执行。** 数据库密码在 PostgreSQL 初始化时写进了数据卷，之后重新生成 `.env` 会连不上旧数据库。`.env` 要和数据卷一起备份，不要提交到代码库。

启动后：

- 界面：`http://<本机>:3000`，账号 `admin`，密码是 `.env` 里的 `LOCAL_PASSWORD`。
- 全局 API token（登记集群、签发应用 token 用）是 `.env` 里的 `CI_RUNNER_API_TOKEN`。

```bash
docker compose ps          # db-push 应该是 exited (0)，其余 running
curl -s http://localhost:3000/health
```

## 配置

都写在 `.env` 里，`init-env.sh` 生成的文件里有注释掉的样例：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `CYCLOPS_VERSION` | `latest` | `36node/cyclops-admin` 的版本，建议固定成具体版本 |
| `GATEWAY_VERSION` | `latest` | `36node/cyclops-gateway` 的版本 |
| `WEB_PORT`、`MQTT_WS_PORT`、`GATEWAY_PORT` | `3000`、`8083`、`9096` | 对外端口 |
| `PROMETHEUS_ENDPOINT`、`LOKI_ENDPOINT` | `http://prometheus:9090`、`http://loki:3100` | 监控页面查询的 Prometheus / Loki。compose 里不带这两个服务，接已有的；没有时监控页面没有数据 |
| `PROMETHEUS_REMOTE_WRITE_URL`、`LOKI_PUSH_URL` | 不设 | 启用 gateway 时，agent 转来的指标、日志写到哪里 |

升级：改 `CYCLOPS_VERSION` 后 `docker compose up -d`。`db-push` 会用新镜像重新同步 schema，再启动新的 `web`。schema 变更删字段或删表时 `db-push` 不会执行、以失败退出，看 `docker compose logs db-push`；确认数据可以丢弃后执行 `docker compose run --rm db-push node schema-push.mjs --accept-data-loss`，再 `docker compose up -d`。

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
