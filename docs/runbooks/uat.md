# Cyclops UAT

2026-12-08 起，UAT 由独立控制端通过 stage agent 部署，使用当前「应用管理」的 `apply` 流程。

| 对象 | 地址 / 位置 |
| --- | --- |
| 独立控制端 | https://cyclops.adventurer.tech |
| 控制端中的 UAT 应用 | https://cyclops.adventurer.tech/apps/app_swxr1q |
| UAT | https://cyclops-uat.36node.com |
| UAT Helm release / namespace | `cyclops-uat` / `cyclops-uat-next`，集群 `k8s-stage`（kubectl context `z-aliyun-stage`） |
| UAT 专属 agent | stage 的 `cyclops-uat-agent` namespace / release |
| UAT 示例集群 | `k8s-stage`，连接 UAT 的 `wss://cyclops-uat.36node.com/mqtt` |
| 示例应用 | `uat-demo-web`（1 副本）、`uat-demo-replicas`（2 副本），各自同名 namespace |

控制端的 agent 和 UAT 的 agent 使用不同凭证、broker 和 namespace。UAT agent 的配置在 [agent-values.json](../../infra/uat/agent-values.json)，保护名单包含初始化时 stage 的已有 namespace；这是 agent 的操作限制，其 Kubernetes RBAC 仍是 cluster-admin，不是硬隔离。新增非示例 namespace 时也要更新保护名单。

旧 UAT 仍在 `cyclops-uat` namespace，旧 Helm release 叫 `cyclops`。旧数据库、工作负载、其他入口均保留；仅旧的 `admin` Ingress 已移除。新 UAT 使用独立的 Postgres、Redis、EMQX，没有迁移旧业务数据。

## 日常部署

main 的 CI 将 chart 推到 Harbor，再用个人令牌调用 `apply` 更新 `cyclops-uat-next/cyclops-uat`。基础配置在 [values.yaml](../../infra/uat/values.yaml)，镜像 tag 用 CI 指纹标签覆盖；不是发布 `.cyclops/` 版本（旧记录不会出现在默认应用列表）。

GitHub 配置：

- `CYCLOPS_BASE_URL`：独立控制端地址。
- `CYCLOPS_UAT_TOKEN`：控制端中 admin 签发、仅允许 `k8s-stage/cyclops-uat-next` 的个人令牌。首次令牌于 2026-12-08 签发，有效 365 天；到期前在「访问令牌」中重签并更新 secret。
- `CYCLOPS_UAT_CLUSTER=k8s-stage`、`CYCLOPS_DEPLOY_UAT=true`。
- Harbor 推送账号沿用 CI 的 `HARBOR_USERNAME` / `HARBOR_PASSWORD`。

PR 预览继续使用独立的 `CYCLOPS_DEPLOY_ENV` / `CYCLOPS_DEPLOY_TOKEN`；启用 UAT 不会自动启用 PR 预览。

## 登录与 agent

UAT 使用 local 认证，用户名 `admin`。密码保存在 stage 的 Secret 中，不写进仓库：

```bash
kubectl --context z-aliyun-stage -n cyclops-uat-next get secret cyclops-uat-secrets \
  -o jsonpath='{.data.LOCAL_PASSWORD}' | base64 -d
```

首次重建时按 [agent 手册](./agent.md)在 UAT 登记 `k8s-stage`，将返回的凭证存入 `cyclops-uat-agent` namespace 的 `cyclops-uat-agent-mqtt` Secret（key 为 `MQTT_PASSWORD`），并准备 `cyclops-agent-registry` 仓库凭证。然后安装：

```bash
helm --kube-context z-aliyun-stage upgrade --install cyclops-uat-agent apps/agent/chart \
  -n cyclops-uat-agent --create-namespace -f infra/uat/agent-values.json
```

不重复签发已有集群的凭证。日常 UAT 升级保留数据库、集群登记和示例应用。agent 目前未启用 Alloy，UAT 未启用观测网关；本次验收覆盖在线状态、部署、实例和 agent 实时日志，不包含集中指标和历史日志。

## 示例初始化与更新

在 UAT 的 stage 集群页登记共享 namespace `uat-demo-web`、`uat-demo-replicas`，授权 `admin`；签发仅允许这两个 namespace 的临时个人令牌。已有 namespace 和应用直接复用。

```bash
pnpm --filter @36node/cyclops-cli build
# CYCLOPS_TOKEN 通过安全的凭证注入方式提供，不写入文件。
CYCLOPS_URL=https://cyclops-uat.36node.com bash tools/dev/uat-samples.sh
```

脚本可重复执行，按集群、namespace 和名称更新应用。values 在 [samples](../../infra/uat/samples/)。示例 chart 来自 `apps/sample-app/chart`，`fullnameOverride` 与应用名一致，满足界面应用的资源名前缀校验。更新 chart 时先 `helm package` / `helm push` 到 `oci://harbor.36node.com/cyclops/charts`，再指定 `UAT_SAMPLE_CHART_VERSION` 运行脚本。初始化后吊销临时令牌。

验收：UAT 登录成功，stage 在线，示例分别 1/1 和 2/2；通过 apply 修改 Web 内容，再用应用回滚恢复原内容；通过 agent 读取实例日志。UAT 自身由控制端应用页管理。

## 回退访问入口

需要回到旧 UAT 时，先把 GitHub 变量 `CYCLOPS_DEPLOY_UAT` 设为 `false`，在控制端保存 UAT 的 values，将 `ingress.enabled` 改为 `false` 并重新部署，再恢复旧入口：

```bash
kubectl --context z-aliyun-stage apply -f infra/uat/legacy-ingress.json
```

[legacy-ingress.json](../../infra/uat/legacy-ingress.json) 是切换前的旧入口配置，不含证书私钥。切回新 UAT 时移除这个旧入口，再启用新 chart 的 Ingress，避免同一域名存在两个 `/` 路由。
