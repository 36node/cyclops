# 应用部署

应用在自己仓库的 `.cyclops/` 里声明怎么部署；cyclops 把部署指令通过 MQTT 下发给目标集群里的 agent，agent 执行 `helm upgrade --install`。决策和取舍见 [ADR-0002](../../adr/0002-declarative-deploy-with-agents.md) 和 [ADR-0003](../../adr/0003-k8s-only-action-trigger-secrets.md)（只支持 K8s 集群和 helm），安装 agent 见 [runbook](../../runbooks/agent.md)。

## 组成

```text
应用仓库                     cyclops（admin + services/deploy）              目标集群
.cyclops/  ──CLI──▶  /api/deploy/*  ──▶  Release / Deployment（Postgres）
                                          │ MQTT（EMQX，认证和授权回调 cyclops）
                                          ▼
                                    cyclops/env/<envId>/cmd  ──▶  agent ──▶ helm
                     TargetState ◀── state / log / result / presence ◀──┘
```

| 单元 | 位置 | 职责 |
| --- | --- | --- |
| 协议 | `packages/agent-protocol` | MQTT topic、指令 / 结果 / 状态的 Zod schema、`.cyclops/` 清单的 schema |
| agent | `apps/agent` | 校验、去重、执行指令；发现自己管理的目标并主动上报状态 |
| 业务层 | `services/deploy` | 集群与凭证、版本、部署、变量覆盖、即时请求（日志等）、MQTT 监听 |
| CLI | `apps/cli` | 读 `.cyclops/`，推 chart，发布版本、部署 |
| 界面和 API | `apps/admin` 的 `/deploy/*`、`/api/deploy/*`、`/api/mqtt/*` | 页面、给 CI 的部署 API、EMQX 的认证 / 授权回调 |

## 概念

| 概念 | 含义 |
| --- | --- |
| 集群（Environment） | 一个接入 cyclops 的 K8s 集群，对应一个 agent、一份凭证 |
| 版本（Release） | 应用 `.cyclops/` 的一次发布，内容不可变：清单、chart 引用、基础 values、各 profile |
| profile | `.cyclops/envs/<profile>.yaml`，一套配置覆盖（如 `uat`、`prod`）。同一集群里可以部署多个 profile |
| 目标（target） | 集群里的一个实例：release + namespace。默认名 `<应用 id>-<profile>`。一个目标只能属于一个应用 |
| 部署（Deployment） | 一次部署或卸载：应用 × 版本 × 集群 × profile。它的 id 就是下发给 agent 的 requestId |

## `.cyclops/` 目录

```text
.cyclops/
  cyclops.yaml        type（目前只有 helm）、id、name、chart 目录、受管服务、可覆盖变量
  values.yaml         基础 values
  envs/<profile>.yaml release / namespace 的覆盖，values
```

values 的优先级：界面上的变量覆盖 > profile > 基础 values。只有 `cyclops.yaml` 的 `variables` 里标了 `overridable` 的变量能在界面上改，改完下次部署生效。

## MQTT

| topic | 方向 | 内容 |
| --- | --- | --- |
| `cyclops/env/<envId>/cmd` | cyclops → agent | 指令。带 requestId、过期时间；会改变目标的指令 agent 先回一行确认 |
| `cyclops/env/<envId>/presence` | agent → cyclops | 在线状态，retained；掉线由遗嘱消息发布 |
| `cyclops/env/<envId>/state/<target>` | agent → cyclops | 目标的工作负载和实例快照，retained。变化时和每 30 秒上报，cyclops 存进 `TargetState`，界面只读库 |
| `cyclops/env/<envId>/log/<requestId>` | agent → cyclops | 执行输出，逐行，带序号 |
| `cyclops/env/<envId>/result/<requestId>` | agent → cyclops | 最终结果，retained，cyclops 处理后清除（cyclops 重启期间的结果不丢） |

指令集是固定的：`deploy`、`uninstall`、`status`、`logs`、`describe`、`restart`、`scale`、`suspend`。按名字操作的指令，agent 会先确认服务 / 实例属于该目标。

## 安全

- **broker**：EMQX 的认证和授权委托给 cyclops（`/api/mqtt/auth`、`/api/mqtt/acl`，带共享的回调 token）。agent 的用户名是 `agent:<envId>`，只能订阅自己的 `cmd`、发布自己集群的上报；cyclops 用服务账号。
- **集群**：先在 cyclops 登记拿到凭证，agent 才能连接；凭证可重新签发、吊销。
- **部署 API**：全局 token（`CI_RUNNER_API_TOKEN`）可以做所有事；按应用签发的 token 只能发布这一个应用，并且只能在签发时指定的集群上部署和操作它（返回 403）。集群写在应用仓库的 workflow 里，这个列表是唯一的限制，所以签发时必须选，没有「不限」；没有列表的旧 token 哪个集群都不能部署，要重新签发。
- **目标归属**：一个集群里的一个目标只能属于一个应用，profile 里指定别的应用的 release / namespace 会被拒绝。
- **agent**：不能部署到系统 namespace 和它自己所在的 namespace。同名的 helm release 已经存在、但不是 cyclops 部署的（没有管理标签），部署和卸载都拒绝，不接管别的工具装的东西。
- **边界**：应用 token 限制的是它能动 cyclops 里的哪些记录。chart 的内容不受限，而 helm agent 是 `cluster-admin`，所以能发布应用的人事实上能在那个集群里做任何事；需要更强的隔离时要收紧 agent 的 RBAC。

## 失败处理

| 情况 | 行为 |
| --- | --- |
| broker 连不上 | 下发指令立刻失败（`BROKER_UNAVAILABLE`），只读页面不受影响 |
| 指令没送到 agent | 30 秒没有收到确认，部署记为失败，可以重试 |
| agent 收到了但没回结果 | 指令 5 分钟有效，再等 10 分钟没有结果记为超时 |
| 重复投递（QoS 1） | agent 按 requestId 去重，重发已有结果 |
| 集群离线或 90 秒没有状态上报 | 界面显示「状态未知」 |

## 验收

本机用 OrbStack 的 K8s 和 docker：`just e2e 0`–`5`（见 `tools/e2e/`）。阶段 5 是[观测数据通道](./observability.md)。阶段 3 用仓库根目录的 `.cyclops/` 把 cyclops 自己部署成 UAT。
