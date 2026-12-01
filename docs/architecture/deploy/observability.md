# 观测数据通道

各环境的指标和日志怎么进到管理集群的 Prometheus / Loki。决策见 [ADR-0002](../../adr/0002-declarative-deploy-with-agents.md) 第 7 条；控制通道（MQTT）见 [应用部署](./overview.md)。

## 数据流

```text
目标环境（K8s 集群 / docker 主机）                      管理集群
┌──────────────────────────────────────────┐          ┌─────────────────────────────────────┐
│ Alloy ──HTTP──▶ agent（本地转发 :9095）  │──HTTPS──▶│ gateway ──▶ Prometheus（remote write）│
│  机器指标、容器指标、日志    带上 agent 凭证 │          │  校验凭证    ──▶ Loki（push）          │
└──────────────────────────────────────────┘          │  写上 cluster=<环境 id>               │
                                                      └─────────────────────────────────────┘
```

- **环境内部是拉，出环境是推。** Alloy 在本地采集，用 remote write / Loki push 写给同环境的 agent。环境只需要出站连接。
- **agent 只转发**：两个固定的写入接口，带上自己的凭证转给网关，不解析、不缓存。凭证只在 agent 手里，Alloy 不需要。
- **网关（`apps/gateway`）**：校验 agent 凭证（调 cyclops-web 的 `/api/mqtt/auth`，和 EMQX 用同一个接口），把每条序列、每个日志流的 `cluster` 标签改成这个凭证对应的环境 id，再写入上游。无状态，可以水平扩展。
- **中心的 Prometheus / Loki 不对外暴露**，对外只有网关的两个写入接口，和 MQTT 入口在同一个域名下。

## 环境标签

`cluster` 标签的值是环境 id，由网关写入：

- 采集端填了 `cluster`（不管填什么）都会被覆盖，重复的会被去掉。一个环境不能冒充另一个环境。
- 网关只改标签，其余内容按字节原样转发，不重新编码样本。
- 只接受 snappy 压缩的 protobuf：Prometheus remote write v1、Loki push。remote write v2 和 Loki 的 JSON 格式返回 415。

## 采集内容

随 agent 分发的 Alloy 配置（默认不启用）：

| | K8s（每个节点一个 Alloy） | docker 主机 |
| --- | --- | --- |
| 机器指标 | 内置的 node-exporter，`job="node-exporter"` | 同左 |
| 容器指标 | kubelet 的 cAdvisor，`job="kubelet"` | 内置的 cAdvisor，`job="cadvisor"` |
| 日志 | 本节点的 Pod 日志，标签 `namespace`、`pod`、`container`、`node` | 容器日志，标签 `container`、`compose_project`、`compose_service` |

配置文件：K8s 是 `apps/agent/chart/files/config.alloy`，docker 主机是 `apps/agent/alloy/compose.alloy`。K8s 对象的状态（kube-state-metrics）不在采集范围内。

## 失败处理

| 情况 | 行为 |
| --- | --- |
| 凭证不对、环境没登记或已吊销 | 网关返回 401，数据被采集端丢弃 |
| cyclops-web 不可用（没法校验凭证） | 网关返回 503，采集端重试。已经校验过的凭证有 1 分钟缓存，这段时间内不受影响 |
| Prometheus / Loki 不可用 | 网关返回 502，采集端重试 |
| 网关或 agent 不可用 | Alloy 把数据留在本地的 WAL 里，恢复后补发 |
| 上游返回 401 / 403 / 404（网关的认证或地址配错，或 Prometheus 没开 remote write 接收） | 网关返回 502，采集端重试，数据不丢 |
| 上游的其他拒绝（如 429、样本乱序的 400） | 状态码原样返回给采集端 |

吊销环境凭证后，网关最多晚 1 分钟才拒绝它的数据。

## 没有做的

- **监控页面还没有按环境过滤。** 现有的概览、节点、存储页面的查询不带 `cluster` 条件。第二个环境的数据进到同一个 Prometheus 之后，这些页面会把多个环境的机器混在一起显示和求和。所以 Alloy 默认不启用；要么等页面改完（ADR-0002 第 8 条），要么先把数据写到一个单独的 Prometheus。
- 管理集群自己的数据没有 `cluster` 标签（它由集群里的 Prometheus 直接采集，不经过网关）。
- 没有按环境的限流和配额，一个环境写得太多会影响所有环境。
- agent 的本地转发端口在环境内部没有认证：同一个集群里的 Pod、同一个 compose 网络里的容器都能往里写，数据会被记在这个环境名下。

## 验收

`just e2e 5`（`tools/e2e/5-observability.sh`）：本机两个环境各装一个 Alloy，确认指标和日志带着各自的环境标签落到 Prometheus / Loki；用一个环境的凭证伪造另一个环境的标签会被改写；错误凭证被拒；Prometheus 停掉期间的数据在恢复后补上。
