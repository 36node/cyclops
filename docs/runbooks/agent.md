# 安装和管理 agent

每个环境（一个 K8s 集群或一台 docker 主机）装一个 agent。agent 主动连 cyclops 的 MQTT 入口，环境不需要开放任何入站端口。设计见 [ADR-0002](../adr/0002-declarative-deploy-with-agents.md)。

## 1. 在 cyclops 里登记环境

「部署 → 环境」页面点「登记环境」，填环境 id（如 `k8s-prod`、`dengbao-01`）和类型，得到这个环境的 agent 凭证。**凭证只显示一次**，丢了就在同一页面「重新签发凭证」（旧凭证立即失效）。

也可以用 API（需要全局 token）：

```bash
curl -X POST "$CYCLOPS_URL/api/deploy/environments" \
  -H "authorization: Bearer $CYCLOPS_ADMIN_TOKEN" -H "content-type: application/json" \
  -d '{"id":"k8s-prod","type":"helm"}'
```

## 2. 安装 agent

K8s 集群（helm 模式）：

```bash
helm upgrade --install cyclops-agent oci://harbor.36node.com/cyclops/charts/cyclops-agent \
  -n cyclops-agent --create-namespace \
  --set envId=k8s-prod \
  --set mqtt.url=wss://<mqtt 域名>/mqtt \
  --set mqtt.password=<凭证>
```

docker 主机（compose 模式），用仓库里的 `apps/agent/compose.yaml`：

```bash
CYCLOPS_ENV_ID=dengbao-01 MQTT_BROKER_URL=wss://<mqtt 域名>/mqtt MQTT_PASSWORD=<凭证> \
  docker compose -f compose.yaml up -d
```

装好后环境在「部署 → 环境」里显示在线。

## 3. 采集指标和日志（可选）

前提：控制端启用了网关（见[控制端安装手册](./control-plane.md)）。数据怎么走见[观测数据通道](../architecture/deploy/observability.md)。

**先看这一条**：cyclops 现有的监控页面还没有按环境过滤。一个环境的数据进到控制端查询的那个 Prometheus 之后，概览、节点页面会把它和原有的机器混在一起显示。在页面改完之前，建议网关先写到一个单独的 Prometheus。

K8s 集群，在安装命令上加：

```bash
  --set gateway.url=https://<mqtt 域名> \
  --set alloy.enabled=true
```

每个节点会多一个 Alloy（DaemonSet），用自己的只读账号，采集机器指标、容器指标和 Pod 日志。

docker 主机，把仓库里的 `apps/agent/alloy/compose.alloy` 放到 `compose.yaml` 旁边的 `alloy/` 目录下，然后：

```bash
CYCLOPS_ENV_ID=dengbao-01 MQTT_BROKER_URL=wss://<mqtt 域名>/mqtt MQTT_PASSWORD=<凭证> \
  CYCLOPS_GATEWAY_URL=https://<mqtt 域名> \
  docker compose -f compose.yaml --profile observability up -d
```

Alloy 容器以特权模式运行（读宿主的 cgroup 和 docker 数据目录）。只填 `gateway.url` / `CYCLOPS_GATEWAY_URL` 而不启用 Alloy 时，agent 只开转发端口（9095），可以让已有的采集器往里写。

确认数据到了：在 Prometheus 里查 `up{cluster="<环境 id>"}`，在 Loki 里查 `{cluster="<环境 id>"}`。

## 4. agent 能做什么、不能做什么

- 只执行固定的几种指令：部署、卸载、查状态、日志、describe、重启、扩缩容、暂停 CronJob。没有执行任意命令的入口。
- 日志、重启这类操作只能针对 cyclops 部署的应用里的服务和实例。
- helm 模式下不能部署到 `kube-system`、`kube-public`、`kube-node-lease` 和 agent 自己所在的 namespace（`CYCLOPS_PROTECTED_NAMESPACES` 可以加更多）。
- helm 模式下不接管别的工具装的 release：同名 release 已经存在、但没有 `cyclops.36node.com/managed=true` 标签时，部署和卸载都会被拒绝。确实要接管时，由人给这个 release 最新一版的 Secret 打上标签：`kubectl -n <namespace> label secret -l owner=helm,name=<release>,status=deployed cyclops.36node.com/managed=true`。
- broker 按环境限制 topic：一个环境的 agent 收不到、也发不出别的环境的消息。
- helm 模式的 agent 目前绑定 `cluster-admin`（要能在任意 namespace 装任意 chart）。

## 5. 吊销和升级

- 吊销后网关最多晚 1 分钟才拒绝这个环境的指标和日志。
- **吊销**：「部署 → 环境」里点「吊销」。之后这个凭证不能再连接，cyclops 也不再向该环境下发指令。已经连着的 agent 要等它下一次重连才会被拒绝；需要立刻断开时重启 EMQX 上对应的连接或直接停掉 agent。
- **升级**：先升 cyclops，再升 agent。协议带版本号，版本不一致时 agent 会拒绝指令并说明原因，不会执行。

## 5. 排查

| 现象 | 看哪里 |
| --- | --- |
| 环境一直离线 | agent 日志里的 `connection error`：`Not authorized` 是凭证不对或已吊销；连接超时是出站到 MQTT 入口不通 |
| 部署提示「指令没有送达 agent」 | 下发后 30 秒内 agent 没有确认，多半是 agent 正在重启，重试即可 |
| 部署提示「MQTT broker 未连接」 | cyclops 自己连不上 EMQX |
| 应用状态显示「状态未知」 | 90 秒内没有收到 agent 上报：环境离线，或 agent 查询集群失败（看 agent 日志） |
