# 观测数据通道

各集群的指标和日志怎么进到管理集群的 Prometheus / Loki。决策见 [ADR-0002](../../adr/0002-declarative-deploy-with-agents.md) 第 7 条；控制通道（MQTT）见 [应用部署](./overview.md)。

## 数据流

```text
目标集群                                              管理集群
┌──────────────────────────────────────────┐          ┌─────────────────────────────────────┐
│ Alloy ──HTTP──▶ agent（本地转发 :9095）  │──HTTPS──▶│ gateway ──▶ Prometheus（remote write）│
│  机器指标、容器指标、日志    带上 agent 凭证 │          │  校验凭证    ──▶ Loki（push）          │
└──────────────────────────────────────────┘          │  写上 cluster=<集群 id>               │
                                                      └─────────────────────────────────────┘
```

- **集群内部是拉，出集群是推。** Alloy 在本地采集，用 remote write / Loki push 写给同集群的 agent。集群只需要出站连接。
- **agent 只转发**：两个固定的写入接口，带上自己的凭证转给网关，不解析、不缓存。凭证只在 agent 手里，Alloy 不需要。
- **网关（`apps/gateway`）**：校验 agent 凭证（调 cyclops-web 的 `/api/agent/verify`，带 `GATEWAY_AUTH_TOKEN`），把每条序列、每个日志流的 `cluster` 标签改成这个凭证对应的集群 id，再写入上游。无状态，可以水平扩展。
- **中心的 Prometheus / Loki 不对外暴露**，对外只有网关的两个写入接口，和 MQTT 入口在同一个域名下。

## 集群标签

`cluster` 标签的值是集群 id，由网关写入：

- 采集端填了 `cluster`（不管填什么）都会被覆盖，重复的会被去掉。一个集群不能冒充另一个集群。
- 网关只改标签，其余内容按字节原样转发，不重新编码样本。
- 只接受 snappy 压缩的 protobuf：Prometheus remote write v1、Loki push。remote write v2 和 Loki 的 JSON 格式返回 415。

## 采集内容

随 agent 分发的 Alloy 配置（默认不启用）：

| | 每个节点一个 Alloy |
| --- | --- |
| 机器指标 | 内置的 node-exporter，`job="node-exporter"` |
| 容器指标 | kubelet 的 cAdvisor，`job="kubelet"` |
| 日志 | 本节点的 Pod 日志，标签 `namespace`、`pod`、`container`、`node` |

配置文件是 `infra/helm/cyclops/files/config.alloy`。K8s 对象的状态（kube-state-metrics）不在采集范围内。

## 谁在读

- 指标：监控页面和应用的「监控」页，见[监控页面按集群查询](../monitoring/multi-cluster.md)。
- 日志：应用「日志」页的历史模式（`services/cyclops/app/logs.ts`），按 `cluster` + `namespace` + Pod 名前缀查。行为见[应用管理的规格](../../specs/current/apps/index.md)。

## 失败处理

| 情况 | 行为 |
| --- | --- |
| 凭证不对、集群没登记或已吊销 | 网关返回 401，数据被采集端丢弃 |
| cyclops-web 不可用（没法校验凭证） | 网关返回 503，采集端重试。已经校验过的凭证有 1 分钟缓存，这段时间内不受影响 |
| Prometheus / Loki 不可用 | 网关返回 502，采集端重试 |
| 网关或 agent 不可用 | Alloy 把数据留在本地的 WAL 里，恢复后补发 |
| 上游返回 401 / 403 / 404（网关的认证或地址配错，或 Prometheus 没开 remote write 接收） | 网关返回 502，采集端重试，数据不丢 |
| 上游的其他拒绝（如 429、样本乱序的 400） | 状态码原样返回给采集端 |

吊销集群凭证后，网关最多晚 1 分钟才拒绝它的数据。

## 没有做的

- **监控页面要配置之后才按集群查询。** 控制端没有设置 `CYCLOPS_LOCAL_CLUSTER_ID` 时，概览、节点页面的查询不带 `cluster` 条件，第二个集群的数据进到同一个 Prometheus 之后会被混在一起显示和求和。所以 Alloy 默认不启用，启用前先设置它，见[监控页面按集群查询](../monitoring/multi-cluster.md)。
- 管理集群自己的数据没有 `cluster` 标签（它由集群里的 Prometheus 直接采集，不经过网关），查询时把「没有标签」算作管理集群。所以管理集群不要再启用 Alloy，否则同一批机器有两份数据。
- 各集群不采集 kube-state-metrics，监控页面上这些集群没有容器状态、节点就绪状态、requests / limits。
- 没有按集群的限流和配额，一个集群写得太多会影响所有集群。
- agent 的本地转发端口在集群内部没有认证：同一个集群里的 Pod 都能往里写，数据会被记在这个集群名下。

## 验收

`just e2e 5`（`tools/e2e/5-observability.sh`）：本机集群装 agent 和 Alloy，确认指标和日志带着集群标签落到 Prometheus / Loki；用另一个集群的凭证伪造另一个集群的标签会被改写；错误凭证被拒；Prometheus 停掉期间的数据在恢复后补上。
