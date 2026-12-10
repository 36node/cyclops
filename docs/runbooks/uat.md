# Cyclops UAT

UAT 是 cyclops 自己的一个部署目标：由另一个 Cyclops 控制端（`CYCLOPS_BASE_URL`）通过目标集群里的 agent 部署，走「应用管理」的 `apply` 流程。

| 对象 | 说明 |
| --- | --- |
| UAT 地址 | https://cyclops-uat.36node.com |
| namespace | `cyclops-uat`，在 GitHub 变量 `CYCLOPS_UAT_CLUSTER` 指定的集群 |
| 控制端 | release `cyclops-uat`，CI 经部署 UAT 的控制端部署 |
| UAT 专属 agent | 同一 namespace 的 release `cyclops-uat-agent`，手工安装，连接 UAT 自己的 `wss://cyclops-uat.36node.com/mqtt` |
| 示例应用 | 只保留 `uat-demo-web`，初始为未部署状态，无部署历史 |
| 自身展示 | UAT 的应用列表登记 `cyclops-uat` 为外部管理应用，只读展示真实状态，部署仍由原控制端负责 |

部署 UAT 的控制端和 UAT 自己的 agent 使用不同的凭证、broker 和 namespace。UAT agent 用和控制端同一个 chart、只打开 agent（[ADR-0012](../adr/0012-one-chart-with-switches.md)），配置在 [agent-values.json](../../infra/uat/agent-values.json)。它的 agent 标识是所在的 namespace `cyclops-uat`，只认自己部署的 release，碰不到生产 agent 部署的应用；保护名单只用默认的系统 namespace，`cyclops-uat` 自己自动受保护。

UAT 使用自带的 Postgres、Redis、EMQX。

## 日常部署

main 的 CI 把 chart 推到 Harbor，再用个人令牌调用 `apply` 更新 `cyclops-uat/cyclops-uat`。chart 和三个镜像用同一个构建版本号 `x.y.z-sha-<提交短 SHA>`（见 [CI](./ci.md)），镜像 tag 跟着 chart 版本走，不单独传；所以在控制端回滚 chart 版本时镜像一起回滚。基础配置在 [values.yaml](../../infra/uat/values.yaml)。不是发布 `.cyclops/` 版本（旧记录不会出现在默认应用列表）。

GitHub 配置：

- `CYCLOPS_BASE_URL`：部署 UAT 的控制端地址。
- `CYCLOPS_UAT_TOKEN`：在控制端由 admin 签发的个人令牌，要能用 `<集群>/cyclops-uat`。管理员的令牌能用全部命名空间，第一次部署时自动登记 `cyclops-uat`（[ADR-0013](../adr/0013-namespaces-without-kinds.md)）。令牌有有效期的话，到期前在「访问令牌」里重签并更新 secret。
- `CYCLOPS_UAT_CLUSTER`：UAT 所在集群的 id；`CYCLOPS_DEPLOY_UAT=true` 时 main 才部署。
- Harbor 推送账号沿用 CI 的 `HARBOR_USERNAME` / `HARBOR_PASSWORD`。

PR 预览使用独立的 `CYCLOPS_DEPLOY_ENV` / `CYCLOPS_DEPLOY_TOKEN`；启用 UAT 不会自动启用 PR 预览。

## 登录与 agent

UAT 使用 local 认证，用户名 `admin`。密码在 Secret `cyclops-uat-secrets` 的 `LOCAL_PASSWORD` 里，不写进仓库：

```bash
kubectl -n cyclops-uat get secret cyclops-uat-secrets \
  -o jsonpath='{.data.LOCAL_PASSWORD}' | base64 -d
```

首次重建时按 [agent 手册](./agent.md)在 UAT 登记集群，把返回的凭证存进 `cyclops-uat` namespace 的 `cyclops-uat-agent-mqtt` Secret（key 为 `MQTT_PASSWORD`），并准备 `cyclops-agent-registry` 仓库凭证。然后安装：

agent 用 CI 推到 Harbor 的 chart，版本取 UAT 控制端当前的版本（控制端应用页或 CI 的构建摘要里的 `x.y.z-sha-…`）。镜像 tag 跟着 chart 版本，不在 values 里写：

```bash
helm upgrade --install cyclops-uat-agent oci://harbor.36node.com/cyclops/charts/cyclops-chart \
  --version <x.y.z-sha-…> -n cyclops-uat -f infra/uat/agent-values.json
```

不要直接装仓库里的 `infra/helm/cyclops`：它的 appVersion 是正式版本号，Harbor 上没有这个 tag 的镜像。

不重复签发已有集群的凭证。日常 UAT 升级保留数据库、集群登记和示例应用。agent 目前没有启用 Alloy，UAT 也没有启用观测网关；验收覆盖在线状态、部署、实例和 agent 实时日志，不包含集中指标和历史日志。

控制端升级不会自动升级独立安装的 agent；涉及协议或能力变更时同步升级 `cyclops-uat-agent`。集群在线但应用状态过期时，控制端会补查该目标；agent 确认 release 不存在后显示「已卸载」，不能把缺失快照直接当作集群离线。ADR-0014 的真实集群验收见[验收记录](./uat-adr14-acceptance.md)。

## 示例初始化与更新

日常 UAT 只保留一个未部署的 `uat-demo-web` 示例。以下脚本用于需要实际部署和回滚的专项验收，会部署两个测试应用；不要为了日常展示运行它。专项测试后恢复单个未部署示例。

需要部署验收时，在 UAT 的集群页登记 namespace `uat-demo-web`、`uat-demo-replicas`，授权 `admin`；签发只允许这两个 namespace 的临时个人令牌。已有 namespace 和应用直接复用。

```bash
pnpm --filter @36node/cyclops-cli build
# CYCLOPS_TOKEN 通过安全的凭证注入方式提供，不写入文件。
CYCLOPS_URL=https://cyclops-uat.36node.com bash tools/dev/uat-samples.sh
```

脚本可重复执行，按集群、namespace 和名称更新应用。values 在 [samples](../../infra/uat/samples/)。示例 chart 来自 `apps/sample-app/chart`，`fullnameOverride` 与应用名一致，满足界面应用的资源名前缀校验。更新 chart 时先 `helm package` / `helm push` 到 CI 用的 Harbor 项目的 `charts` 仓库，再指定 `UAT_SAMPLE_CHART_VERSION` 运行脚本。初始化后吊销临时令牌。

验收：UAT 登录成功，集群在线，示例分别 1/1 和 2/2；通过 apply 修改 Web 内容，再用应用回滚恢复原内容；通过 agent 读取实例日志。UAT 自身由部署它的控制端的应用页管理。

## 回退访问入口

需要回到切换前的入口时，先把 GitHub 变量 `CYCLOPS_DEPLOY_UAT` 设为 `false`，在控制端把 UAT 的 `ingress.enabled` 改成 `false` 并重新部署，再应用 [legacy-ingress.json](../../infra/uat/legacy-ingress.json)（切换前的入口配置，不含证书私钥）。切回时先删掉这个入口，再启用 chart 的 Ingress，避免同一域名有两个 `/` 路由。
