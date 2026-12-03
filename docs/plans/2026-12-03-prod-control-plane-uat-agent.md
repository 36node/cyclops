# 控制端上生产、UAT 接 agent、试点一个应用：实施计划

> 状态：P0 已确认，P1 进行中（2026-12-03）。
> 依据：[ADR-0002](../adr/0002-declarative-deploy-with-agents.md)、[ADR-0003](../adr/0003-k8s-only-action-trigger-secrets.md)；前一步：[K8s only、Action、Secret](./2026-12-02-k8s-only-action-secrets.md)（K1–K6 已在分支上完成，只在本机 OrbStack 验证过）。
> 目标：新链路第一次在真实集群上跑通。生产集群装控制端，UAT 集群装 agent，选一个真实应用经 agent 部署到 UAT。

## 做完是什么样

- 生产集群里有一个新的 cyclops 控制端，有 HTTPS 域名，能登录。
- UAT 集群在「部署 → 集群」里显示在线，公钥指纹核对过。
- 一个真实应用在 UAT 上由 cyclops 部署出来：先手工用 CLI，再由它自己仓库的 GitHub Action 触发。日志、重启、回滚、卸载、Secret 各走一遍。
- 现有的部署方式一处没动，随时可以退回去。

这次不做：迁移其他应用、给生产集群装 agent、cyclops 自己的 UAT 改走新链路、合并分支和发版、多集群监控（网关）。它们在最后的「之后」里。

## 三个要先说清楚的约束

1. **新控制端和现有的 cyclops 并存，不替换。** 这个分支已经删掉了旧部署链路（runner、playbook）。现有的线上 cyclops 如果还在给应用做部署，升级它就等于断掉那些应用的部署入口。所以新控制端装在新的 namespace（`cyclops`）、用新的域名，旧的原样留着。
2. **镜像从 PR 的 CI 构建里拿，不先合并。** agent、gateway、cli 还没发过版，Harbor 里没有它们的镜像和 chart。推分支、开一个 draft PR，CI 会构建并推送 `harbor.36node.com/cyclops/<组件>:pr-<编号>`；chart 直接用仓库目录（`infra/helm/cyclops`、`apps/agent/chart`）。好处是不用合并就能上真实集群，而且这是 CI 改动（M1、M4、K5）第一次真的在 CI 上跑。PR 上的部署步骤在没配变量时会自动跳过，不会误部署。
3. **生产集群上的命令由你执行，或者每一步你明确同意后我执行。** 我准备 values 文件和命令，先在 UAT 集群或本机演练一遍。

## 阶段

| 阶段 | 内容 | 在哪做 | 完成标准 |
| --- | --- | --- | --- |
| P0 | 确认前提 | 不动任何集群 | 下面「需要你确认的」都有答案 |
| P1 | 出镜像 | GitHub、Harbor | CI 通过，9 个镜像带 `pr-<编号>` tag |
| P2 | 生产装控制端 | 生产集群 | 能用 HTTPS 登录；从集群外能连上 `wss://cyclops.adventurer.tech/mqtt` |
| P3 | UAT 装 agent | UAT 集群 | 集群在线，指纹一致，样例应用部署和卸载成功 |
| P4 | 试点应用 | 应用仓库、UAT 集群 | 验收清单全过 |
| P5 | 记录和决定 | 文档 | 手册按实际情况改完；决定是否继续迁移 |

按顺序做，每一阶段过了再做下一阶段。

### P0：确认前提

只读地查清楚这些，不改任何东西：

- **两个集群**：生产和 UAT 各是哪个（kube context），ingress controller 的类名，默认 StorageClass，能不能从 Harbor 拉 `cyclops` 项目的镜像（要不要 imagePullSecret）。
- **域名和证书**：界面、部署 API 和 MQTT 入口都用 `cyclops.adventurer.tech`，agent 连 `wss://cyclops.adventurer.tech/mqtt`（chart 已改成不填 `mqttHost` 时共用 `webHost`）。证书用 `adventurer.tech` 的通配符证书。**必须是 HTTPS**：浏览器里录入 Secret 用的加密接口在普通 HTTP 下不可用。
- **网络**：UAT 集群的 Pod 能不能出站访问 MQTT 域名的 443。agent 只出站，UAT 不需要开任何入站端口。
- **现有的线上 cyclops**：在哪个 namespace、哪个域名，现在还有哪些应用靠它部署。只是为了确认新的不和它冲突。
- **试点应用**：见 P4 的挑选条件。

### P1：出镜像

1. 推分支，开 draft PR（标题注明先不合并）。
2. 看 CI：lint、typecheck、test、镜像构建。这是这些 workflow 改动第一次真的跑，预计要修几轮。已知没验证过的点：
   - agent / CLI 镜像构建时要从 Docker Hub 拉基础镜像和工具镜像。
   - action 内部用 `docker run -v "$PWD:/work"`，在 ARC 的 runner 上没跑过。
3. 记下要用的 tag：`admin`、`db`、`agent`、`cli`（`gateway` 这次不用）。

完成标准：CI 绿，`docker pull harbor.36node.com/cyclops/agent:pr-<编号>` 能拉到。

### P2：生产装控制端

按[控制端安装手册](../runbooks/control-plane.md)，差别只有 chart 来源和镜像 tag：

```yaml
# values-control.yaml
web:
  image: { tag: pr-<编号> }
  authMode: local
db:
  image: { tag: pr-<编号> }
postgres:
  storage: 10Gi
ingress:
  enabled: true
  className: traefik
  webHost: cyclops.adventurer.tech # MQTT 也走这个域名的 /mqtt
  tlsSecretName: adventurer-tech-tls # 通配符证书，装之前先在 cyclops namespace 里建好
```

```bash
helm upgrade --install cyclops ./infra/helm/cyclops -n cyclops --create-namespace -f values-control.yaml
```

这次有意不开的：

- **网关（`gateway.enabled`）和 `CYCLOPS_LOCAL_CLUSTER_ID`**：不开时监控页面和现在完全一样。多集群监控放到试点跑通之后。
- **Stargate 登录**：chart 还不支持，先用内置管理员账号。密码和全局 token 在 Secret `cyclops-secrets` 里，全局 token 不进任何 CI。

验证：

- `kubectl -n cyclops rollout status deploy/cyclops-web`，浏览器用 HTTPS 登录。
- 从笔记本连一次 `wss://cyclops.adventurer.tech/mqtt`（用错误的凭证，期望得到「未授权」而不是连接失败）。**WSS 和 TLS 之前只在本机用明文验证过，这是第一次真验证**，最可能卡在 ingress 的 WebSocket 超时或路径改写上。
- 给 postgres 的 PVC 做一次备份或快照，确认能恢复。里面是集群登记、token、版本和部署记录。

回退：`helm uninstall cyclops -n cyclops`。它是新装的，不影响任何现有东西。

### P3：UAT 装 agent

1. 在新控制端「部署 → 集群」登记集群，id 建议 `k8s-uat`，记下凭证（只显示一次）。
2. 在 UAT 集群装 agent：

   ```bash
   helm upgrade --install cyclops-agent ./apps/agent/chart -n cyclops-agent --create-namespace \
     --set envId=k8s-uat \
     --set image.tag=pr-<编号> \
     --set mqtt.url=wss://cyclops.adventurer.tech/mqtt \
     --set mqtt.password=<凭证>
   ```

3. 集群显示在线后核对公钥指纹（[agent 手册](../runbooks/agent.md)第 2 节）。
4. 用仓库里的 `apps/sample-app` 冒烟：从笔记本用 CLI 发布、部署到 `k8s-uat`，看状态和日志，再卸载。这一步不涉及任何真实应用，先确认链路本身通。

要知道的两点：

- agent 绑定的是 `cluster-admin`。它只执行固定的几种指令，也不接管不是它装的 release，但权限本身是全集群的。把 UAT 上不希望被碰的 namespace 加进 `CYCLOPS_PROTECTED_NAMESPACES`。
- 不启用 Alloy（`alloy.enabled` 保持默认的 false）。

回退：`helm uninstall cyclops-agent -n cyclops-agent`，在控制端吊销这个集群的凭证。

### P4：试点应用

**挑选条件**（都满足最好）：

- 已经有 helm chart，镜像由它自己的 CI 推到 Harbor。
- 无状态，或者状态在集群外（数据库不随 chart 部署）。
- UAT 上短时间不可用没人受影响。
- 需要 1–2 个 Secret，正好验证 Secret 录入。
- 仓库在 36node 组织里，能改 workflow。

**分两步，先不碰现有实例：**

1. **并排装一个新的。** 在应用仓库写 `.cyclops/`（[接入手册](../runbooks/onboard-app.md)），profile 用一个新名字（如 `trial`），release 和 namespace 默认是 `<应用>-trial`，域名用一个新的。这样和 UAT 上现有的那个实例互不影响。
   - 给这个应用签发 token，只勾选 `k8s-uat`。
   - 从笔记本用 CLI 发布和部署；在界面上录入 Secret；确认应用能访问。
   - 在应用仓库的 workflow 里加一步 action，推一次代码，确认自动部署。发版之前 action 要用 `cli-image` 指到 `pr-<编号>` 的 CLI 镜像；另外 cyclops 仓库要在 Actions 设置里允许组织内的仓库使用它的 action。
2. **接管现有的 UAT 实例**（可选，第 1 步稳定后再做）。profile `uat` 里显式写现有的 release 名和 namespace，由人给现有 release 打上接管标签（agent 手册第 4 节），再部署。回退办法是用原来的方式对同一个 release 再部署一次。

**验收清单：**

| 项 | 怎么验 |
| --- | --- |
| 部署 | CLI 和 action 各一次，Pod 就绪，页面能访问 |
| 状态 | 详情页的服务和实例与 `kubectl get pods` 一致 |
| 日志 | 界面上能看到应用日志 |
| 重启、扩缩容 | 界面操作后集群里生效 |
| Secret | 录入、修改（Pod 重启并拿到新值）、删除 |
| 改变量 | 界面上改一个 `overridable` 的变量后重新部署生效 |
| 回滚 | 部署一个新版本后回滚到上一个 |
| 权限 | 用这个应用的 token 部署别的应用、或部署到没勾选的集群，都被拒绝 |
| 断线 | 重启 agent，集群先离线再恢复，期间下发的部署给出明确的失败提示 |
| 卸载 | 卸载 `trial` 实例，namespace 里的资源清掉 |

### P5：记录和决定

- 把实际踩到的问题改进手册（控制端、agent、接入、CI）。
- 更新[迁移计划](./2026-11-25-migrate-and-retire-runner.md)的实施记录：哪些「没在 CI 上跑过」「没在真实集群验证」的条目现在验证了。
- 决定下一步做「之后」里的哪一项。

## 已确认的（2026-12-03）

- **集群**：生产是 kube context `z-aliyun-prod`，UAT 是 `z-aliyun-stage`。两边的 ingress controller 都是 traefik，存储是阿里云盘的几个 StorageClass。
- **域名和证书**：`cyclops.adventurer.tech`，界面和 MQTT 共用；`adventurer.tech` 的通配符证书。生产集群里现有的 `adventurer.tech` 站点各用各的证书 Secret，没看到现成的通配符证书 Secret，所以装之前要在 `cyclops` namespace 里建一个（上面叫 `adventurer-tech-tls`）。
- **现有的 cyclops 都在 UAT 集群，生产集群里没有**。UAT 集群里有两套，都带 runner（旧链路）：
  - namespace `cyclops-uat`：`cyclops-uat.36node.com`
  - namespace `cyclops`：`cyclops.z-aliyun-stage.36node.com`

  两套都原样保留。新控制端装在生产集群的 `cyclops` namespace，和它们不在一个集群，不冲突。
- **UAT 上装 agent 时把 `cyclops`、`cyclops-uat` 加进 `CYCLOPS_PROTECTED_NAMESPACES`**，避免新链路误碰旧实例。本仓库 `.cyclops/envs/uat.yaml` 的目标正好是 `cyclops-uat`，在「之后」的第 2 步之前不要往 `k8s-uat` 部署应用 `cyclops`。
- **试点应用：mekong**。UAT 集群里现有两个实例：`mekong-next-uat`（admin-web、cpo-sandbox、xingxing-robot、tbox-consumer，postgresql 和 redis 随 chart）和 `mekong-test`（api、auth、bus-tbox 等）。按 P4 先并排装一个 `mekong-trial`，不碰这两个。
- **同意推分支、开 draft PR 出镜像。**

## 还要确认的

1. **试点实例连哪套 stargate-next。** 建议先连 UAT 现有的那套（`stargate-next-mekong-uat`），不迁它。数据库和 redis 已定做进 chart，见下面「试点应用 mekong-next 的现状」。
2. **mekong 带数据库**（postgresql 随 chart 部署）。并排装的 `mekong-trial` 会是一个空库，要确认空库能不能起来、要不要导一份测试数据。
3. **通配符证书的 Secret 由谁建。** 证书和私钥我不经手，由你在生产集群建好后告诉我 Secret 名。
4. **`cyclops.adventurer.tech` 的 DNS** 解析到生产集群的 ingress。

## 试点应用 mekong-next 的现状

仓库 `36node-mekong/mekong-next`（只读看过仓库和 UAT 集群，没有改动）：

- **它现在就是靠 UAT 那套旧 cyclops 部署的。** CI 先 upsert 应用配置（`.github/workflows/mekong-next-app-settings.json`），再调 webhook 触发 playbook（cluster 镜像，`site: mekong`，inventory `z-aliyun-stage`）；PR 关闭时调 webhook 卸载。这也说明旧 cyclops 现在不能动。
- **chart 是现成的**：`deploy/helm-chart`（`bus-chart`），发版时推到 `oci://harbor.36node.com/mekong-next/bus-chart`。约 18 个组件（admin-web、api、bus-tbox、tbox-consumer、xingxing-robot、cpo-sandbox、若干 Job 和备份任务），values 一千多行。
- **chart 不是全部。** UAT 的 namespace 里还有 postgresql 和 redis，chart 的模板里没有它们，应该是 playbook 另外装的。playbook 的 `extraVars` 里还有一批配置。模板里引用 Secret 的地方有 43 处。
- **它依赖另一个应用 stargate-next**（namespace `stargate-next-mekong-uat`，同样由旧 cyclops 部署，有自己的 app settings）。

所以它比一般的试点应用重，P4 前面要加一步盘点：

1. 看 cluster 仓库里 `site: mekong` 的 playbook 除了 `helm install` 还做了什么（装数据库和 redis、建 Secret、传哪些 values）。
2. 把 `extraVars` 对应成 `.cyclops/values.yaml` 和 `envs/trial.yaml`，把 Secret 列成 `cyclops.yaml` 的 `secrets`。chart 现在怎么读 Secret（自己建还是引用已有的）决定要不要改 chart。
3. 定试点实例的依赖：
   - postgresql 和 redis：新链路只装应用的 chart，不会替它装数据库。**已定：做进 chart**，给 `bus-chart` 加可选的 postgresql 和 redis（默认关闭，现有的 UAT 和生产部署不受影响；试点和以后的 PR 预览打开）。
   - stargate-next：试点实例先连 UAT 现有的那套，不迁它。
4. 试点实例只起一部分组件也可以（例如 admin-web + api），备份和定时 Job 先关掉，避免两个实例同时跑任务。

P3（样例应用冒烟）不依赖这些，可以先做。

## 风险

- **控制端是单实例**：postgres、redis、EMQX 都是 chart 自带的单副本。试点阶段可以接受；它挂了的后果是不能下发新的部署，已经部署的应用不受影响。正式承载生产部署之前要换成外部实例或至少做好备份。
- **`pr-<编号>` 的镜像 tag 会随 PR 的每次推送变化**，Harbor 也可能有清理策略。P2、P3 装好后记下镜像的 digest；试点通过后尽快发版，换成正式版本号。
- **控制端和 agent 的版本要对得上**：协议带版本号，不一致时 agent 会拒绝指令。两边用同一个 PR 的镜像。
- **全局 token 和 agent 凭证的保管**：谁拿到全局 token 就能登记集群和签发应用 token。只放在生产集群的 Secret 和你的密码管理器里。
- **agent 的 `cluster-admin`**：见 P3。收紧 RBAC 是「之后」的事。

## 之后

按建议的顺序：

1. 合并分支、发第一个正式版本，控制端和 agent 换成正式版本的镜像和 chart。
2. cyclops 自己的 UAT 和 PR 预览改由控制端部署（设置 `CYCLOPS_DEPLOY_ENV`、`CYCLOPS_DEPLOY_UAT`）。
3. 启用网关和 `CYCLOPS_LOCAL_CLUSTER_ID`，UAT 的指标和日志进控制端（先确认中心 Prometheus 开了 remote write 接收）。
4. 盘点线上应用（迁移计划的 M0），逐个迁移。
5. 生产集群装 agent。这一步之前要先收紧 agent 的 RBAC、换掉单实例的 postgres 和 EMQX。
6. 等保的 K3s 集群接入。
