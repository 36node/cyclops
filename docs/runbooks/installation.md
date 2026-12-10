# Cyclops 安装总览

这份文档说明装一套 Cyclops 需要哪些组件、各功能依赖什么、有哪些环境变量，以及装完怎么确认。具体的安装步骤在各自的手册里：

| 要做的事 | 手册 |
| --- | --- |
| 在管理集群里安装、升级控制端 | [安装控制端 cyclops](./control-plane.md) |
| 登记集群、在目标集群装 agent、采集指标和日志 | [安装和管理 agent](./agent.md) |
| 让一个应用经 cyclops 部署 | [给应用接入 cyclops](./onboard-app.md) |
| 不用 K8s，在一台机器上用 docker compose 跑起来 | [用 Docker 部署控制端](./docker.md) |

设计背景见 [ADR-0002](../adr/0002-declarative-deploy-with-agents.md) 和[应用部署](../architecture/deploy/overview.md)。

## 组件

控制端用 helm chart 安装（仓库里的 `infra/helm/cyclops`，发版后在 `oci://registry-1.docker.io/36node/cyclops-chart`），装出来的东西：

| 组件 | 说明 | 开关 |
| --- | --- | --- |
| web | 管理界面和部署 API（`36node/cyclops-admin` 镜像，端口 3000）。启动前由 initContainer `db-migrate` 用同一个镜像在 `/app/db` 执行 `node migrate-deploy.mjs` 应用 SQL migrations。 | 必装 |
| postgres | 数据库，单实例，带 PVC。 | 填 `postgres.externalUrl` 就用外部的，不再部署自带的 |
| redis | 单实例。目前只有健康检查会访问它。 | 填 `redis.externalUrl` 就用外部的，不再部署自带的 |
| emqx | MQTT broker，控制端和各集群的 agent 经它通信。用 web 签的 JWT 认证和授权（过渡期还会回调 web 认旧版 agent 的凭证）。 | 填 `emqx.externalUrl` 就用外部的，不再部署自带的；同时把 `emqx.jwtSecret` 填成外部 EMQX 配置的 JWT 密钥 |
| gateway | 观测数据网关：接收各集群 agent 转来的指标和日志，写上集群标签后写入 Prometheus 和 Loki。 | `gateway.enabled`，默认不装 |
| ingress | 界面和部署 API、给 agent 用的 MQTT over WebSocket（`/mqtt`），以及启用网关后的写入接口。 | `ingress.enabled`，默认不装 |
| agent | 在本集群执行部署指令，见 [agent 手册](./agent.md)。 | `agent.enabled`，默认不装 |

以上控制端组件都受 `controlPlane.enabled`（默认 `true`）控制，只装 agent 时关掉它。

每个要部署应用的集群里再装一个 agent，用的是同一个 chart：`controlPlane.enabled=false`、`agent.enabled=true`，见 [agent 手册](./agent.md)。控制端所在的集群也要部署应用时，可以在控制端的 release 上直接打开 `agent.enabled`。agent 主动连控制端的 MQTT 入口，目标集群不需要开放入站端口。

Prometheus、Loki 不在 chart 里，用集群里已有的。

## 前置条件

- 管理集群里的一个 namespace，和一个能从各目标集群访问到的域名（agent 要连进来）。对外必须走 HTTPS：录入 Secret 时浏览器端的加密接口只在 HTTPS 下可用。
- 能拉到 Docker Hub 上的 `36node/cyclops-admin`（启用网关时还有 `36node/cyclops-gateway`）。发布的 chart 里已经写好了对应的版本：从 0.3.0 起所有组件使用统一版本，打包时也写进 `gateway.image.tag`。
- 要用监控页面：一个 web 能访问到的 Prometheus，见下面的指标要求。
- 要接收其他集群的指标：这个 Prometheus 要开 remote write 接收，见[控制端手册](./control-plane.md)第 4 节。

## 各功能的依赖

| 功能 | 依赖 | 缺失时 |
| --- | --- | --- |
| 集群监控（概览、节点、存储、警报） | `PROMETHEUS_ENDPOINT` 指向的 Prometheus 里有下面列的指标和警报规则 | 对应的卡片和页面显示没有数据或报错，不影响应用部署 |
| 应用管理（部署、启停、日志、版本） | EMQX、目标集群里在线的 agent | 集群显示离线，指令发不出去 |
| 应用的历史日志 | `LOKI_ENDPOINT` 指向的 Loki 里有该应用所在集群的 Pod 日志 | 历史日志页提示没有启用采集，实时日志照常 |
| 应用的 CPU、内存、网络曲线 | Prometheus 里有该应用所在集群的容器指标（cAdvisor） | 曲线没有数据 |
| 凭证与 Secrets | 目标集群里在线的 agent；控制端走 HTTPS（值在浏览器里用目标集群的公钥加密，控制端只转发密文，见 [ADR-0003](../adr/0003-k8s-only-action-trigger-secrets.md)） | 无法录入 |

应用的日志有两种来源：实时日志经 agent 从目标集群读，不需要 Loki；历史日志查 `LOKI_ENDPOINT` 指向的 Loki，要求目标集群启用了日志采集、控制端启用了网关（日志带 `cluster`、`namespace`、`pod`、`container` 标签）。没有 Loki 或没有采集时，历史日志页会提示，其他功能不受影响。

### 指标要求

节点页面（kube-state-metrics 和 node-exporter）：

```text
kube_node_info
kube_node_status_condition
kube_node_created
node_uname_info
node_boot_time_seconds
node_cpu_seconds_total
node_memory_MemAvailable_bytes
node_memory_MemTotal_bytes
node_filesystem_size_bytes
node_filesystem_avail_bytes
```

概览另外用到（kube-state-metrics）：

```text
kube_pod_status_phase
kube_pod_container_resource_requests
kube_pod_container_resource_limits
kube_node_status_allocatable
```

存储页面和概览里的存储卡片（rook-ceph mgr）：

```text
ceph_health_status
ceph_cluster_total_bytes
ceph_cluster_total_used_bytes
ceph_osd_metadata
ceph_osd_up
ceph_osd_in
ceph_osd_stat_bytes
ceph_osd_stat_bytes_used
```

集群不用 rook-ceph 时，存储相关的页面和卡片没有数据，其他不受影响。

应用的资源曲线（kubelet 的 cAdvisor）：

```text
container_cpu_usage_seconds_total
container_memory_working_set_bytes
container_network_receive_bytes_total
container_network_transmit_bytes_total
container_start_time_seconds
```

每个查询具体怎么写见 [概览](../architecture/monitoring/glance/promql-mapping.md)、[节点](../architecture/monitoring/node/promql-mapping.md)、[存储](../architecture/monitoring/storage/promql-mapping.md) 的 PromQL 对照。

### 只靠 agent 上报的集群

agent 附带的 Alloy（`alloy.enabled=true`）采集机器指标（等同 node-exporter）、容器指标（cAdvisor）和 Pod 日志，**不采集 kube-state-metrics 和 ceph 的指标**。所以数据只来自 agent 的集群：

- 有：节点列表和节点的 CPU、内存、磁盘，应用的资源曲线。
- 没有：节点状态和角色（显示「未知」「没有数据」）、Pod 数量、资源申请量、存储。

要补齐这些，需要在那个集群里另装 kube-state-metrics，并让采集器经 agent 的转发端口写进来（见 [agent 手册](./agent.md)第 3 节）。这条路径没有验证过。

### 警报

警报页面读 Prometheus 的 rules API：

```text
GET <PROMETHEUS_ENDPOINT>/api/v1/rules
```

只展示 `type=alerting` 的规则，并排除 `severity=none` 的（如 `Watchdog`、`InfoInhibitor`）。状态对应关系：

| Prometheus state | 界面显示 |
| --- | --- |
| `firing` | 警报中 |
| `pending` | 判定中 |
| 其他 | 正常 |

详情里读 `annotations.summary`、`annotations.description` 和 `alerts[].activeAt`。Prometheus 没有加载规则，或规则没写这些 annotation 时，页面能打开，内容为空或不完整。规则怎么写见 [Prometheus 警报规则](../architecture/monitoring/prometheus-alert-rules.md)。

## 环境变量

下面是 web 读取的变量。「来源」一列说明用 chart 安装时它从哪来：

- **chart**：chart 按 values 写好，不用管。
- **Secret**：首次安装时随机生成，存在 Secret `cyclops-secrets` 里，升级和重装沿用。
- **extraEnv**：chart 不设置，需要时写在 `web.extraEnv` 里；不写就用默认值。

| 变量 | 来源 | 说明 |
| --- | --- | --- |
| `DATABASE_URL` | Secret | Postgres 连接串。用外部库时取 `postgres.externalUrl`。 |
| `REDIS_URL` | chart | 取自带的 redis 或 `redis.externalUrl`。 |
| `KUBE_NAMESPACE` | chart | web 所在的 namespace，写进登录会话。 |
| `CYCLOPS_DEPLOY_ENABLED` | chart | 固定为 `true`。设为 `false` 时启动不连 broker，界面也不列出登记的集群。 |
| `MQTT_BROKER_URL`、`MQTT_USERNAME` | chart | 控制端自己连 EMQX 的地址和用户名。 |
| `MQTT_TOPIC_ROOT` | chart | `emqx.topicRoot`，默认 `cyclops`。同一个 broker 上有多套 cyclops 时各用各的。 |
| `MQTT_JWT_SECRET` | Secret | 签 MQTT JWT 的密钥，web 和 EMQX 共用。填了 `emqx.jwtSecret` 就用它，否则首次安装随机生成、之后沿用。 |
| `GATEWAY_AUTH_TOKEN` | Secret | 网关回调 web 校验 agent 凭证时带的 token，至少 20 位；过渡期 EMQX 的 HTTP 回调也用它。升级时沿用旧的 `MQTT_AUTH_HOOK_TOKEN` 的值。 |
| `MQTT_PASSWORD` | Secret | 弃用，过渡期保留：EMQX 的 HTTP 回调校验控制端旧版本的服务账号。 |
| `CI_RUNNER_API_TOKEN` | Secret | 部署 API 的全局 token，至少 20 位，能操作所有应用。用来登记集群、签发应用 token，不要放进 CI。 |
| `CYCLOPS_AUTH_MODE` | chart | `web.authMode`：`local` 或 `stargate`，chart 默认 `local`。 |
| `LOCAL_USERNAME` | chart | `web.localUsername`，默认 `admin`。 |
| `LOCAL_PASSWORD` | Secret | 本地模式的管理员密码。 |
| `STARGATE_ENDPOINT`、`STARGATE_API_KEY`、`STARGATE_NAMESPACE`、`CYCLOPS_ORIGIN`、`CYCLOPS_ADMIN_ACCOUNT_IDS` | extraEnv | Stargate 模式才需要。 |
| `PROMETHEUS_ENDPOINT` | extraEnv | 默认 `http://prometheus-kube-prometheus-prometheus.monitoring:9090`，Prometheus 不在这个地址时要改。 |
| `PROMETHEUS_TIMEOUT_MS` | extraEnv | 查询超时。 |
| `CYCLOPS_LOCAL_CLUSTER_ID` | extraEnv | 管理集群的集群 id。有其他集群的数据写进同一个 Prometheus 时必须设置，见[监控页面按集群查询](../architecture/monitoring/multi-cluster.md)。 |
| `LOKI_ENDPOINT` | extraEnv | 应用的历史日志从这里查。默认 `http://loki-gateway.loki`，Loki 不在这个地址时要改。 |
| `LOKI_TIMEOUT_MS`、`LOKI_BASIC_AUTH` | extraEnv | 查询超时；Loki 开了 basic auth 时的 `用户:密码`。 |
| `LOKI_TAIL_SSE_*` | extraEnv | 目前没有用到。 |
| `GLANCE_REFRESH_MS`、`NODE_MONITORING_REFRESH_MS`、`STORAGE_MONITORING_REFRESH_MS`、`APPLICATION_REFRESH_MS` | extraEnv | 各页面自动刷新的间隔。 |
| `PASSWORD_RSA_PRIVATE_KEY` | Secret `cyclops-secrets` | 登录时加密密码用的 RSA 私钥。chart 首次安装时生成，升级沿用；公钥由 web 从私钥算出。 |

本地开发用的完整列表见仓库根目录的 `env.example`。

`web.extraEnv` 的写法：

```yaml
web:
  extraEnv:
    PROMETHEUS_ENDPOINT: http://prometheus.monitoring:9090
    CYCLOPS_LOCAL_CLUSTER_ID: k8s-prod
```

### 认证模式

- `local`（chart 默认）：内置一个管理员账号，用户名 `web.localUsername`，密码在 Secret `cyclops-secrets` 的 `LOCAL_PASSWORD` 里，取法见[控制端手册](./control-plane.md)第 2 节。
- `stargate`：接入 Stargate 0.3.0，通过 refresh 接口实时验证会话，不配置 JWT 密钥。经 `web.extraEnv` 传入地址、API key、公开 origin 和管理员 accountId，见 [Stargate 接入](./stargate.md)。尚未做真实集群端到端验证。

## 安装顺序

1. 按[控制端手册](./control-plane.md)安装控制端，取出管理员密码。
2. 需要监控页面时，用 `web.extraEnv` 把 `PROMETHEUS_ENDPOINT` 指到 Prometheus。
3. 按 [agent 手册](./agent.md)登记集群、在目标集群装 agent。
4. 要看其他集群的指标：按控制端手册第 4 节启用网关并设置 `CYCLOPS_LOCAL_CLUSTER_ID`，再按 agent 手册第 3 节启用采集。
5. 按[应用接入手册](./onboard-app.md)给应用签发 token、写 `.cyclops/`、加 workflow。

## 装完后的检查

```bash
kubectl -n cyclops rollout status deploy/cyclops-web
```

```bash
curl -fsS https://<界面域名>/health
```

`/health` 检查 Postgres 和 Redis，都正常才返回成功；它不检查 EMQX 和 Prometheus。

然后在界面里看：

- 能用管理员账号登录。
- 「集群监控」：登记过的集群显示在线；管理集群的概览、节点有数据。
- 集群详情的「接入」页：agent 在线，能签发应用 token。
- 「应用管理」：应用发布并部署后出现在列表里，能看到实例状态和日志。
- 「凭证与 Secrets」：能给一个 namespace 录入 Secret。

## 常见问题

| 现象 | 先看什么 |
| --- | --- |
| 升级后新的 web Pod 起不来，停在 initContainer | `kubectl -n cyclops get pods` 找到停在 `Init` 的那个新 Pod，再 `kubectl -n cyclops logs <新 Pod> -c db-migrate`。迁移失败时新 Pod 不会启动；不要强制重置数据库。现有库须先完成 baseline，见[数据库迁移](./database-migrations.md)。 |
| 升级过程中界面短暂返回 502 | web Pod 切换的那几秒会有，等 rollout 完成。 |
| 监控页面没有数据或报错 | web 能不能访问 `PROMETHEUS_ENDPOINT`；Prometheus 里有没有上面列的指标。 |
| 概览、节点页面把几个集群的机器混在一起 | 没有设置 `CYCLOPS_LOCAL_CLUSTER_ID`。 |
| 某个集群的节点状态显示「未知」 | 这个集群只有 agent 上报的数据，没有 kube-state-metrics，见上面「只靠 agent 上报的集群」。 |
| 集群显示离线、agent 连不上 | [agent 手册](./agent.md)第 7 节。 |
| 部署失败、拉不到镜像或 chart | [应用接入手册](./onboard-app.md)第 5 节。 |

## 已知限制

- postgres、redis、emqx 都是单实例；Stargate 模式没有验证过；卸载不会删除 Secret 和 postgres 的 PVC。详见[控制端手册](./control-plane.md)的已知限制。

## 相关文档

- [架构总览](../architecture/overview.md)
- [应用部署](../architecture/deploy/overview.md)、[观测数据通道](../architecture/deploy/observability.md)
- [监控页面按集群查询](../architecture/monitoring/multi-cluster.md)
- [发版](./release.md)、[CI](./ci.md)
