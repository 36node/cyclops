# 应用 = 命名空间里的一个 chart：管理后台改版实施计划

> 状态：进行中（2026-12-04 晚开始）。进度记在最后的「实施记录」里。
> 依据：[ADR-0004](../adr/0004-app-is-a-chart-in-a-namespace.md)（本次新增）；在 [ADR-0002](../adr/0002-declarative-deploy-with-agents.md)、[ADR-0003](../adr/0003-k8s-only-action-trigger-secrets.md) 的 agent 链路上改。
> 设计稿：已定稿（2026-12-04），九块画板：应用管理、新建应用、应用页、集群监控、集群页、凭证与 Secrets、镜像仓库、两种角色的菜单。

## 目标

1. 管理后台按设计稿改版：应用在界面上创建（名称、chart 地址、集群与命名空间、Helm values、Secrets），不再要求应用仓库有 `.cyclops/`。
2. 用一个真实应用走通：控制端在生产集群（`https://cyclops.adventurer.tech`），**崇明 UAT** 由新界面创建并部署到 stage 集群的 `u-admin` 命名空间，域名 `app-<应用 id 后 6 位>.36node.com`。
3. 这个应用在界面上的服务、日志、监控、警报、配置、版本、设置都接上真实数据，在内置浏览器里逐项验证。

## 这次确认过的做法

| 事项 | 做法 |
| --- | --- |
| 域名 | 控制端是 `cyclops.adventurer.tech`（已在用）。应用域名用 `*.36node.com`：随机主机名已实测能到 stage 的入口，证书由 cert-manager 按域名签 |
| chart 资源名前缀 | 今晚改 mekong-next 的 bus-chart，资源名带 release 前缀，发新 chart 版本（用户选定）。agent 的部署前检查对这一条强制执行 |
| 监控通路 | 按 ADR-0002 第 7 条接：生产开 cyclops 网关；生产 Prometheus 打开 remote-write 接收（会重启一次，用户已同意）；日志写生产 Loki；stage 装 Alloy，只采集 cyclops 管理的命名空间 |
| 认证服务 | 崇明 UAT 复用 stage 上 `chongming-next` 里现有的 stargate，两个密钥从那边的 Secret 用管道传过来，不显示 |
| 已有的东西 | stage 的 `chongming-next`（昨天用旧模型部署的）和旧 cyclops（`cyclops`、`cyclops-uat`）不动；新旧两种应用今晚并存 |
| 凭证 | 不显示、不读出任何值；不替用户在线上页面输入密码，浏览器验证前请用户自己登录一次 |

## 模型（契约，先定）

| 概念 | 定义 |
| --- | --- |
| 应用 | 一个 helm chart 在一个集群的一个命名空间里的一次安装。id 是 `app_` 加 6 位小写字母数字，创建前就生成；名称由用户填，可以重名 |
| release 名 | `<名称>-<id 后 6 位>`，创建后不变 |
| 命名空间 | 隔离和权限的单位。每个账号在每个集群有一个个人命名空间 `u-<账号>`，第一次用到时创建；能用一个命名空间的账号能看到并操作里面全部应用。共享命名空间（多账号）只建表和运维界面，团队功能以后做 |
| 配置 | Helm values 的 YAML 原文，存在应用上；每次部署把当时的 values 和 chart 版本记在部署记录里，回滚按记录重放 |
| 应用 Secrets | 沿用现有机制：值用集群公钥加密，只存在集群里的 `<release>-cyclops-secrets`。设计稿上写的 `<release>-secrets` 改成这个现有名字，不另起一套 |
| 共享 Secrets、仓库凭证 | 挂在「集群 × 命名空间」上。共享 Secrets 存进 `shared-secrets`；仓库凭证由 agent 在拉 chart 时按仓库地址匹配 |
| 角色 | 平台运维：能看集群监控、管命名空间。普通用户：只看到应用管理、凭证与 Secrets、镜像仓库 |

chart 的约束，由 agent 在部署前用 `helm template` 检查，不通过就拒绝并说明哪一条：

1. 只能有命名空间级的资源，不能有 Namespace、ClusterRole 这类集群级资源。
2. 资源不能写别的命名空间。
3. 资源名以 release 名开头。

agent 不再用 `--create-namespace`：命名空间由 agent 按指令先建好并打上管理标签，受保护的命名空间仍然拒绝。

## 步骤

按顺序做；前五步是崇明 UAT 这条线必须有的，后面是把设计稿剩下的部分补齐。每一步的验证通过才算完成。

| 步骤 | 内容 | 验证 |
| --- | --- | --- |
| P1 契约 | Prisma 加表（只加不改：`App`、`ClusterNamespace`、`NamespaceSecret`）。`Deployment` 不改：每次部署生成一条 `Release` 存当时的 chart 版本和 values，沿用现有链路；agent 协议加可选字段（部署前检查、建命名空间、读 chart 默认值），协议版本不变，旧目标照常工作 | `just gen`、协议和 services 的单元测试 |
| P2 chart | mekong-next 的 bus-chart 加资源名前缀（开关控制，关掉时渲染结果和现在逐字一致），发新版本到 Harbor | 打开开关后 `helm template` 的每个资源名都以 release 名开头，没有集群级资源；关掉时和基线 diff 为空 |
| P3 agent | 部署前检查；建命名空间；按 release 标签发现服务（不再要白名单）；读 chart 默认值；共享 Secrets 和仓库凭证的指令 | agent 单元测试；对样例 chart 的三条约束各有一个被拒绝的用例 |
| P4 业务层 | `services/deploy` 加应用、命名空间、部署、回滚、values、Secrets 的函数；`services/cyclops` 加按应用查询的指标、日志、警报（都带 `cluster`、`namespace` 和 release 前缀） | 单元测试；`just check` |
| P5 界面（应用线） | 新菜单；应用管理、新建应用（三个标签页、全屏 values 编辑器）、应用页七个标签页 | 本地起 admin，在内置浏览器里对照设计稿逐页看 |
| P6 界面（其余） | 集群监控、集群页（概览、节点、存储、警报、应用、命名空间、接入）、凭证与 Secrets、镜像仓库改版、两种角色的菜单 | 同上 |
| P7 上线 | 构建 `pilot-<哈希>` 镜像；升级生产控制端（开网关）；生产 Prometheus 开 remote-write；升级 stage 的 agent 并装 Alloy | 见下面「会改动集群的操作」和「上线后的验证」 |
| P8 崇明 UAT | 在新界面创建应用、录 Secrets、部署到 stage 的 `u-admin` | 见「上线后的验证」 |
| P9 文档 | ADR-0004、`docs/specs/current`、术语表、应用部署架构文档、runbook；本文的实施记录 | `just check`（含文档链接检查） |

来不及做完的步骤会在实施记录里写明停在哪里，不会说成完成。

## 会改动集群的操作（全部在这里）

| 位置 | 操作 | 回退 |
| --- | --- | --- |
| Harbor | 推 `admin`、`db`、`agent`、`gateway` 的 `pilot-<哈希>` 镜像；推 bus-chart 的新版本到 `mekong-next/charts` | 删 tag |
| 生产 `cyclops` | `helm upgrade cyclops`：新镜像、开网关、配置 Prometheus / Loki 地址；数据库只加表加列 | `helm rollback cyclops`；新表留着不影响旧版本 |
| 生产 `monitoring` | 给 Prometheus 打开 remote-write 接收（Prometheus 重启一次） | 关掉这个开关，再重启一次 |
| stage `cyclops-agent` | `helm upgrade cyclops-agent`：新镜像、网关地址、开 Alloy | `helm rollback cyclops-agent` |
| stage `u-admin` | agent 新建这个命名空间，部署崇明 UAT 一个 release（含它自己的数据库和 redis） | 在 cyclops 里卸载，删 PVC 和命名空间 |

不碰生产的其他命名空间，不碰 stage 上现有的任何命名空间（只读取 `chongming-next` 里 stargate 的两个密钥，用管道传递）。清单之外的改动会先停下来问。PR #19 不合并。

## 上线后的验证

每一项都在内置浏览器里看 cyclops 的页面，再用 `kubectl --context z-aliyun-stage` 对一遍。

| 项 | 通过标准 |
| --- | --- |
| 创建并部署 | 应用管理里出现崇明 UAT，状态运行中；`helm -n u-admin list` 有 `chongming-uat-<后 6 位>`，资源名都带这个前缀 |
| 访问 | `https://app-<后 6 位>.36node.com/` 证书有效，返回登录页或跳转 |
| 服务 | 服务和实例的名字、数量、就绪状态和 `kubectl get pods` 一致；重启一个服务后 Pod 换新 |
| 日志 | 页面上的日志和 `kubectl logs` 对得上 |
| 监控 | CPU、内存、重启次数、网络四张图有数据，数值和 stage 的 Prometheus 同一时刻的查询接近 |
| 警报 | 页面能列出和这个应用有关的警报；没有时显示空状态而不是报错 |
| 配置 | 改一项 values 后保存并部署，helm revision 加一，渲染结果里对应的值变了 |
| 版本 | 操作记录里有每次部署；回滚到上一条后 values 回到上一版 |
| Secrets | 只显示名称；改一个值后重新部署，Pod 重启 |
| 约束 | 用一个带 ClusterRole 的 chart 试着部署，被拒绝，集群里没有变化 |
| 旧应用 | 昨天的 `chongming-next` 仍然在线，状态正常 |

## 不在这次范围里

- 团队和成员管理（共享命名空间只有运维界面）。
- agent 改用按命名空间受限的身份执行 helm（现在仍是 `cluster-admin`，靠部署前检查约束）。ADR-0004 里记为下一步。
- 镜像仓库页「正在使用的应用」对平台以外的仓库的统计。
- `.cyclops/` 和 CLI 的发布命令：保留，不作为创建应用的入口；是否删除另行决定。

## 实施记录

（随进度填写）
