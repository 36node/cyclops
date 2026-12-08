# 安装控制端 cyclops

控制端是下发部署指令的那一个 cyclops：CI 和 CLI 调它的部署 API，各集群的 agent 连它的 MQTT 入口。它由人用 helm 安装和升级，不经自己部署自己（否则每次部署都会重启正在下发指令的 web 和 EMQX）。UAT、PR 预览都是它的部署目标。设计见 [ADR-0002](../adr/0002-declarative-deploy-with-agents.md)，切换背景见[迁移计划](../plans/2026-11-25-migrate-and-retire-runner.md)。

## 1. 准备

- 管理集群里的一个 namespace（下面用 `cyclops`）。**不要用 `cyclops-uat`**，那是 UAT 的部署目标。
- 域名：界面和部署 API 一个（下面用 `cyclops.example.com`）。MQTT over WebSocket 可以另用一个（`cyclops-mqtt.example.com`），也可以不填 `ingress.mqttHost`、和界面共用一个域名（agent 连 `wss://cyclops.example.com/mqtt`）。agent 从别的集群连进来，这个域名要能从那些集群访问到。
- 镜像和 chart 由发版流程推到 Docker Hub：chart 是 `oci://registry-1.docker.io/36node/cyclops-chart`，镜像是 `36node/cyclops-admin`（web 和同步 schema 的 initContainer 共用）、`36node/cyclops-gateway`（见[发版](./release.md)）。还没发版时用仓库里的 `infra/helm/cyclops` 目录代替 chart 地址，并用 `--set web.image.tag` 指定镜像。

## 2. 安装

`values-control.yaml`：

```yaml
web:
  authMode: local # 内置管理员账号，密码在 Secret 里
postgres:
  storage: 10Gi
ingress:
  enabled: true
  className: nginx # 按集群实际情况
  webHost: cyclops.example.com
  mqttHost: cyclops-mqtt.example.com # 不填就和 webHost 共用
  tlsSecretName: cyclops-tls # 留空表示 TLS 由上游负载均衡终结
```

```bash
helm upgrade --install cyclops oci://registry-1.docker.io/36node/cyclops-chart \
  --version <版本> -n cyclops --create-namespace -f values-control.yaml
```

```bash
kubectl -n cyclops rollout status deploy/cyclops-web
```

密钥在首次安装时随机生成，存在 Secret `cyclops-secrets` 里，升级和重装都会沿用：

```bash
kubectl -n cyclops get secret cyclops-secrets -o jsonpath='{.data.LOCAL_PASSWORD}' | base64 -d
```

```bash
kubectl -n cyclops get secret cyclops-secrets -o jsonpath='{.data.CI_RUNNER_API_TOKEN}' | base64 -d
```

前一个是管理员（用户名 `admin`）的登录密码，后一个是部署 API 的全局 token（登记集群、签发应用 token 用，不要放进 CI）。

## 3. 接入集群和 CI

Cyclops 自己的 UAT 已改用个人令牌和 `apply`，配置见 [UAT 手册](./uat.md)。下面的应用令牌配置用于 `.cyclops/` 链路和 PR 预览。

1. 按 [agent 手册](./agent.md) 登记集群、在目标集群装 agent，`mqtt.url` 填 `wss://cyclops-mqtt.example.com/mqtt`。集群在「集群监控」里显示在线才算接通。
2. 进任意一个集群的「接入」页，在「应用 token」里给应用 `cyclops` 签发 token，勾选它可以部署到的集群（至少一个；以后要部署到新的集群就重新签发）。
3. 在 GitHub 仓库里设置：

   | 名称 | 类型 | 值 |
   | --- | --- | --- |
   | `CYCLOPS_BASE_URL` | secret | `https://cyclops.example.com` |
   | `CYCLOPS_DEPLOY_TOKEN` | secret | 第 2 步的应用 token |
   | `CYCLOPS_DEPLOY_ENV` | variable | 第 1 步登记的集群 id。设置后 PR 预览开始走新链路 |
   | `CYCLOPS_DEPLOY_UAT` | variable | `true`。只在按迁移计划完成 UAT 切换之后设置 |

## 4. 接收各集群的指标和日志（可选）

网关默认不部署。启用前确认：

- 目标 Prometheus 开了 remote write 接收（启动参数 `--web.enable-remote-write-receiver`，默认是关的）。**现有的中心 Prometheus 有没有开，需要先确认。** 用 kube-prometheus-stack 时是 Prometheus 资源上的 `spec.enableRemoteWriteReceiver: true`（Prometheus 会重启一次）；要同时写进这个 chart 的 values（`prometheus.prometheusSpec.enableRemoteWriteReceiver`），只用 `kubectl patch` 改的话，下次 `helm upgrade` 会被改回去。
- 告诉 cyclops 管理集群叫什么，监控页面才会按集群查询（否则其他集群的数据写进同一个 Prometheus 之后，概览、节点页面会把多个集群混在一起）：

  ```yaml
  web:
    extraEnv:
      CYCLOPS_LOCAL_CLUSTER_ID: <管理集群的集群 id> # 管理集群登记过的话，和登记的 id 一样
  ```

  给 Prometheus 配 `external_labels` 不起作用（它不影响本地查询），原因和页面的行为见[监控页面按集群查询](../architecture/monitoring/multi-cluster.md)。

在 `values-control.yaml` 里加：

```yaml
gateway:
  enabled: true
  # 镜像版本不用填：发布的 chart 里写着打包时 gateway 的版本。用仓库里的 chart 目录安装时才要 --set gateway.image.tag
  prometheusRemoteWriteUrl: http://<prometheus>:9090/api/v1/write
  lokiPushUrl: http://<loki>/loki/api/v1/push
```

写入接口（`/api/v1/write`、`/loki/api/v1/push`）会挂在 `ingress.mqttHost` 这个域名下（没填就是 `webHost`），agent 的 `gateway.url` 填 `https://<这个域名>`。然后按 [agent 手册](./agent.md) 第 3 节在各集群启用采集。

ingress 的请求体大小上限要放得下一批数据（建议 8MB 以上，nginx ingress 是 `nginx.ingress.kubernetes.io/proxy-body-size`）：ingress 返回的 413 会让采集端直接丢掉这批数据。

## 5. 升级

```bash
helm upgrade cyclops oci://registry-1.docker.io/36node/cyclops-chart \
  --version <新版本> -n cyclops --reset-then-reuse-values
```

用 `--reset-then-reuse-values`（helm 3.14 起）：沿用你自己设过的 values，其余用新 chart 的默认值。`--reuse-values` 会把旧 chart 的默认值（比如旧的镜像地址）也一起带过来。

### 从 Harbor 上的 chart 换到 Docker Hub（2026-12-08 之后的版本）

早先的 chart 叫 `cyclops`，推在 Harbor 上，镜像是 Harbor 上的 admin、db、gateway 三个。现在 chart 叫 `cyclops-chart`，同步 schema 的 initContainer 改用 admin 镜像，不再有 db 镜像（[ADR-0007](../adr/0007-release-artifacts.md)）。换过来时用上面的命令升级；如果安装时显式设过 `web.image.repository`、`gateway.image.repository`、`db.image.*`，删掉或改成 Docker Hub 的地址（`db.image.*` 已经没有用了）。release 名不变，换 chart 名不影响已有资源。

先升控制端，再升各集群的 agent。升级期间 web 和 EMQX 会重启，agent 会自动重连。升级要避开正在进行的部署：重启期间完成的部署，结果能不能补报上来没有验证过。

### 从带任务表的版本升级（2026-12-05 之后的版本）

新的 schema 删掉了 `Task`、`TaskLog` 两张表（[ADR-0005](../adr/0005-no-built-in-registry.md)）。web 的 initContainer 同步 schema 时不带确认参数（`node schema-push.mjs`，行为和 `prisma db push` 一样）：两张表是空的会直接删掉；有数据时它会停下来报「会丢数据」，新的 web Pod 起不来（旧 Pod 继续服务）。

升级前先看行数；有数据就先确认可以丢弃，再手工删表：

```bash
kubectl -n cyclops exec <postgres pod> -- psql -U <用户> -d <库> -c 'select count(*) from "Task"; select count(*) from "TaskLog";'
kubectl -n cyclops exec <postgres pod> -- psql -U <用户> -d <库> -c 'drop table "TaskLog"; drop table "Task";'
```

当时 schema 由单独的 db 镜像同步，新版 admin 不读这两张表，所以那时也可以只升 web 镜像、暂时不升 db 镜像；现在两者是同一个镜像，要先处理好表再升级。

### 升级到按名称部署的版本（2026-12-07 之后的版本）

新的 schema 给 `App` 加了「集群 + 命名空间 + 名称」唯一约束（[ADR-0006](../adr/0006-ci-applies-apps-by-name.md)）。同步 schema 时遇到新增唯一约束一律要求确认（表是空的也一样），initContainer 会失败、新的 web Pod 起不来。升级前先备份，确认没有重名，再手工建好同名索引：

```bash
kubectl -n cyclops exec cyclops-postgres-0 -c postgres -- sh -c 'pg_dump -U postgres "$POSTGRES_DB"' > cyclops-backup.sql
kubectl -n cyclops exec cyclops-postgres-0 -c postgres -- sh -c 'psql -U postgres -d "$POSTGRES_DB" -c "select environment_id, namespace, name, count(*) from \"App\" group by 1,2,3 having count(*) > 1;"'
kubectl -n cyclops exec cyclops-postgres-0 -c postgres -- sh -c 'psql -U postgres -d "$POSTGRES_DB" -c "create unique index \"App_environment_id_namespace_name_key\" on \"App\"(environment_id, namespace, name);"'
```

索引名和 Prisma 生成的一致，之后同步脚本认为已经同步，只加其余的新字段和 `UserToken` 表。

## 已知限制

- postgres、redis、emqx 都是 chart 自带的单实例。要用外部实例时填对应的 `externalUrl`，填了就不再部署自带的（把 `enabled` 设成 `false` 也一样）；外部 EMQX 还要把 `emqx.jwtSecret` 填成它配置的 JWT 密钥，同一个 broker 上有别的 cyclops 时再给 `emqx.topicRoot` 换一个值。
- `authMode: stargate` 没有在这个 chart 上验证过：Stargate 的地址和 API key 要通过 `web.extraEnv` 传入，`STARGATE_JWT_SECRET` 是 chart 随机生成的，和现有 Stargate 对不上。要接 Stargate 需要先补 chart。
- 卸载不会删除 Secret 和 postgres 的 PVC，彻底清理要手动删。
