# 监控页面按集群查询

各集群的指标经[观测网关](../deploy/observability.md)写进同一个 Prometheus，带 `cluster=<集群 id>` 标签。监控页面（概览、警报、节点、存储）按顶栏选中的集群查询。决策见 [ADR-0002](../../adr/0002-declarative-deploy-with-agents.md) 第 8 条。

## 什么时候生效

由环境变量 `CYCLOPS_LOCAL_CLUSTER_ID`（管理集群的集群 id）决定，逻辑在 `services/cyclops/scope.ts` 的 `resolveMonitoringView`：

| 情况 | 行为 |
| --- | --- |
| 没有设置 `CYCLOPS_LOCAL_CLUSTER_ID`；或者一个集群都没登记；或者登记的只有管理集群自己 | 查询不加集群条件，和多集群之前完全一样。顶栏在监控页面不显示切换器 |
| 设置了，登记的只有一个集群，而它不是管理集群 | 所有查询限定在这个集群（Prometheus 里还有管理集群自己的数据，不限定会混进来）。顶栏不显示切换器 |
| 设置了，并且有不止一个集群，顶栏选了一个 | 所有查询限定在这个集群 |
| 设置了，并且有不止一个集群，顶栏是「全部集群」 | 每个集群各查一次，并排显示：概览是每个集群一张卡片，节点列表多一列「集群」 |

集群列表 = 在「集群监控」里登记的集群，界面上只出现这些，也不标哪个是管理集群（2026-12-05 起；之前没登记的管理集群也会列出一张卡片）。管理集群登记了（装了 agent）的话，`CYCLOPS_LOCAL_CLUSTER_ID` 要和它登记的 id 一样，没有标签的数据算它的。没登记的话它不出现在界面里：它的节点、告警（没有 `cluster` 标签的实例）、存储都不显示，也不算到别的集群头上；`CYCLOPS_LOCAL_CLUSTER_ID` 仍然要设置，否则查询不分集群，它的数据会混进登记的集群里。

「全部集群」不是把条件去掉。不同集群会有同名的节点、同名的 namespace 和 Pod，现有查询里的 `by (instance)`、`on (namespace, pod)` 在混合数据上会把它们算成同一个，所以任何一条查询都只查一个集群。

## 管理集群的数据没有标签

管理集群自己的指标由集群里的 Prometheus 直接采集，不经过网关，没有 `cluster` 标签。

给 Prometheus 配 `external_labels` 解决不了：`external_labels` 只在数据发往外部（remote write、联邦、Alertmanager）时附加，本地查询里看不到。在一个配了 `external_labels: {cluster: mgmt}` 的 Prometheus 上，`up{cluster="mgmt"}` 查不到任何东西。

所以在查询层处理：选中管理集群时条件是 `cluster=~"<id>|"`，同时匹配「标签等于这个 id」和「没有这个标签」；其他集群是 `cluster="<id>"`。

后果：管理集群如果既被 Prometheus 直接采集、又启用了 agent 的 Alloy 经网关上报，同一批机器会有两份数据（一份没标签、一份有标签），都会被算进管理集群，数值翻倍。**管理集群不要启用 Alloy。**

## 条件怎么加

`@repo/prometheus` 的 `promQuery` / `promScalar` / `promQueryRange` 接受一个 `cluster` 参数。不为空时，`scopeQuery`（`packages/prometheus/scope.ts`）用 PromQL 解析器找出查询里的每个向量选择器，在里面加上集群条件：

```text
sum(rate(node_cpu_seconds_total{mode="idle"}[5m]))
→ sum(rate(node_cpu_seconds_total{cluster="k8s-prod",mode="idle"}[5m]))
```

- 查询本身不用改，新写的查询只要把 `cluster` 传下去就不会漏。解析失败、或者查询里没有选择器时直接报错，不会不带条件地发出去。
- 集群 id 会拼进 PromQL：页面只接受等于某个已知集群 id 的 URL 参数，`clusterMatcher` 再按格式校验一次。
- 警报不是 PromQL（`/api/v1/rules`）：按告警实例的 `cluster` 标签过滤，没有标签的算管理集群的；规则在某个集群里的状态只看属于这个集群的实例。要让别的集群的告警带上标签，告警规则的表达式里要保留 `cluster`（`sum by (cluster, …)`）。

## 各集群能看到什么

经网关上报的集群只采集 node-exporter 和 cAdvisor，没有 kube-state-metrics，也没有 Ceph：

| 页面 | 管理集群（登记了才出现在界面里） | 经网关上报的集群 |
| --- | --- | --- |
| 概览 · 集群卡片（全部集群） | 节点数、CPU、内存、告警数 | 同左（都来自 node-exporter 和告警规则） |
| 概览 · 警报信息 | 有 | 有（告警规则保留了 `cluster` 标签时） |
| 概览 · 容器状态、Requests / Limits / Allocatable | 有 | 没有数据，页面上有说明 |
| 概览 · 存储，存储页面 | 有 | 不显示，说明这个集群没有采集存储的指标 |
| 节点 · 列表 | kube-state-metrics 的节点 | 按上报指标的机器列出（`node_uname_info`），就绪状态「未知」，没有年龄 |
| 节点 · CPU / 内存趋势 | 有 | 有 |

节点数用 `count(count by (instance) (node_uname_info))`：所有集群都有 node-exporter。

## 不按集群的

- **存储（Ceph）**：`ceph_*` 查询不加集群条件。只有管理集群有 Ceph，查询已经用 `job="rook-ceph-mgr"` 限定。
- **应用的状态和实时日志**：来自 agent（MQTT），本来就是按集群的，不查 Prometheus / Loki。
- **应用的历史日志**：查 Loki，总是带 `cluster="<集群 id>"`。和指标不同，这里不把「没有标签」算作管理集群：日志都经网关写入，都带标签，而同一个 Loki 里可能还有别的来源写进来的、不带 `cluster` 标签的日志。管理集群的应用要有历史日志，它的日志也要经网关写入。

## 当前集群怎么传

顶栏切换器把集群放在 URL 的 `env` 参数里（和部署页面共用），链接可以分享。侧边栏在监控页面和旧的应用列表（`/deploy/apps`）之间跳转时保留这个参数；概览卡片上的链接、警报规则到详情的链接也带着它。

## 验收

单元测试：`packages/prometheus/scope.test.ts`（条件注入）、`alert-rules.test.ts`（警报过滤）、`services/cyclops/scope.test.ts`（视图解析；页面用到的每条查询的每个选择器都带上了条件）。

本机看页面：往本地 Prometheus 写三组假数据（无标签、两个集群），让 cyclops 查它：

```bash
cd apps/gateway
pnpm exec tsx scripts/e2e-seed.ts http://127.0.0.1:9091 - 3 kube      # 管理集群：3 个节点，带 kube-state-metrics
pnpm exec tsx scripts/e2e-seed.ts http://127.0.0.1:9091 e2e-other 2   # 另一个集群：2 个节点，只有 node-exporter
cd ../..
PROMETHEUS_ENDPOINT=http://127.0.0.1:9091 CYCLOPS_LOCAL_CLUSTER_ID=mgmt just dev-web
```

假数据 5 分钟后过期，要再看就再跑一次。
