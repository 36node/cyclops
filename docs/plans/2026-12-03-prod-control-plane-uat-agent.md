# 控制端上生产、stage 接 agent、用 cyclops 部署崇明公交：实施计划

> 状态：S1–S6 已完成并验证（2026-12-03，见最后的「实施记录」）。三个目标都达成；登录崇明页面、GitHub Action 触发不在这次范围内，还没做。
> 依据：[ADR-0002](../adr/0002-declarative-deploy-with-agents.md)、[ADR-0003](../adr/0003-k8s-only-action-trigger-secrets.md)；前一步：[K8s only、Action、Secret](./2026-12-02-k8s-only-action-secrets.md)。
> 应用一侧的材料在 [36node-mekong/mekong-next#159](https://github.com/36node-mekong/mekong-next/pull/159)（`.cyclops/`、`chongming` profile、stargate 的 values）。

## 目标

1. 生产集群（`z-aliyun-prod`）里有 cyclops 控制端：`https://cyclops.adventurer.tech`。
2. stage 集群（`z-aliyun-stage`）里有 agent，在控制端显示在线。
3. 崇明公交（应用 `mekong-next`、profile `chongming`、namespace `chongming-next`）由 cyclops 部署在 stage 上，并且能通过 cyclops 控制。

「能通过 cyclops 控制」按下面这些判定，每一项都要在 cyclops 和集群两边对得上：部署、状态、日志、重启、扩缩容、暂停和恢复定时任务、改 Secret、回滚。

不在这次范围里：登录崇明的页面（第一个 stargate 账号怎么建还没查清）、崇明的业务数据、合并 cyclops 的 PR 和发版、多集群监控、生产集群装 agent、现有两套旧 cyclops（stage 的 `cyclops`、`cyclops-uat`，原样保留）。

## 现状（2026-12-03 只读查到的）

| 项 | 现状 |
| --- | --- |
| 生产的 `cyclops` namespace | 不存在，控制端没装 |
| stage 的 `cyclops-agent`、`chongming-next` namespace | 都不存在。崇明是全新安装，不是接管 |
| cyclops 的镜像 | Harbor 里没有 `pr-19`。CI 排队 7 小时没开始 |
| CI 为什么不跑 | stage 集群里 ARC 的 listener 连 `api.github.com` 一直报 `EOF`，四个组织的 runner 都接不到任务。mekong-next 的 PR 也受影响 |
| 节点架构 | 两个集群都是 amd64 |
| 生产的证书 | 现有 `adventurer.tech` 站点都是 cert-manager 用 `letsencrypt-alidns` 自动签的，不需要手工建证书 Secret |
| 生产的存储 | 有两个默认 StorageClass；pudong-next 的数据库用 `ceph-block`。控制端的 chart 现在不能指定 StorageClass |
| 崇明用的镜像 | `bus-admin-web:3.2.0`、`bus-job:3.2.0`、`db:3.2.0` 都在 Harbor 里 |
| 公网 DNS | 本机的代理把所有域名解析成假地址，这里查不出来，改用实际访问来验证 |

## 需要你做的（只有这几件，一次给齐）

1. **DNS 两条 A 记录**：
   - `cyclops.adventurer.tech`，和 `admin.adventurer.tech` 指向同一个地址。
   - `chongming-next.36node.com`，和 `cyclops-uat.36node.com` 指向同一个地址。
2. **确认下面三个默认做法**，不同意的告诉我换哪种：
   - **镜像**：不等 CI，我在本机构建 `linux/amd64` 的 `admin`、`db`、`agent`、`cli` 四个镜像，推到 `harbor.36node.com/cyclops/`，tag 用 `pilot-<提交短哈希>`（不会变，不占用 `pr-19`）。本机已经登录过 Harbor。runner 的网络问题请你另外处理，修好后 CI 会自己跑，和这条线互不耽误。
   - **证书**：改用 cert-manager 自动签 `cyclops.adventurer.tech` 的单域名证书，和生产现有站点一样，不用通配符证书，也没有人经手私钥。
   - **凭证**：我不显示、不读出任何凭证的值，只在命令之间用管道传递。具体是：控制端的全局 token 从生产的 Secret 直接传给 CLI；agent 凭证从登记接口的返回直接传给 `helm`；崇明的数据库密码和 stargate 的两个密钥现场随机生成；`MQTT_JWT_PRIVATE_KEY` 从 stage 上 `mekong-next-uat` 现有的 Secret 直接传给 `cyclops secret set`。
3. **一次性授权下面「会改动集群的操作」清单。** 清单之外的任何改动我会停下来问。

## 会改动集群的操作（全部在这里）

| 集群 | 操作 | 回退 |
| --- | --- | --- |
| Harbor | 推 4 个 `pilot-<哈希>` 镜像；推 `sample-app` 和 `bus-chart` 的 chart 到 `cyclops/charts`、`mekong-next/charts` | 删 tag |
| 生产 | `helm upgrade --install cyclops ./infra/helm/cyclops -n cyclops --create-namespace -f values-control.yaml` | `helm uninstall cyclops -n cyclops`，再删 namespace |
| stage | `helm upgrade --install cyclops-agent ./apps/agent/chart -n cyclops-agent --create-namespace …` | `helm uninstall`，在控制端吊销凭证 |
| stage | agent 部署和卸载 `sample-app`（namespace `sample-app-smoke`） | 卸载即回退 |
| stage | 建 namespace `chongming-next`，装 `stargate-postgresql`、`stargate-redis`、`stargate-next` 三个 release | `helm uninstall` 三个 release，删 PVC |
| stage | agent 部署 `mekong-next` 的 `chongming` profile；之后的重启、扩缩容、暂停定时任务、改 Secret、回滚都是对这一个 release | 在 cyclops 里卸载，删 PVC |

生产集群上只有第二行那一条命令（可能因为修配置重复执行）。不碰生产的其他 namespace，不碰 stage 上现有的任何 namespace。

## 步骤和每一步怎么验证

每一步验证通过才做下一步；不通过就停在那一步，修到通过或者报告卡在哪里。验证结果记在本文最后的「实施记录」里。

### S1：出镜像

- 给控制端 chart 加 `postgres.storageClass`（不填时和现在一样），提交、推到 PR。
- 用 `docker buildx bake` 构建并推送四个镜像。

| 验证 | 通过标准 |
| --- | --- |
| `docker manifest inspect harbor.36node.com/cyclops/<组件>:pilot-<哈希>` | 四个都存在，架构是 `amd64` |
| `just check` | 通过 |
| `helm template` 带和不带 `postgres.storageClass` | 不带时输出和改之前一致 |

记下四个镜像的 digest。

### S2：生产装控制端

values：镜像用 S1 的 tag，`authMode: local`，`postgres.storage: 10Gi`、`postgres.storageClass: ceph-block`，ingress 用 traefik、`webHost: cyclops.adventurer.tech`、cert-manager 的 annotation、`tlsSecretName: cyclops-tls`。不开网关。装之前先 `helm template | kubectl apply --dry-run=server` 看一遍。

| 验证 | 通过标准 |
| --- | --- |
| `kubectl -n cyclops get pods` | web、postgres、redis、emqx 都 Ready，数据库初始化 Job 完成，没有拉不到镜像 |
| `kubectl -n cyclops get certificate` | `Ready=True` |
| `curl -sS -o /dev/null -w '%{http_code} %{ssl_verify_result}' https://cyclops.adventurer.tech/` | 能连上，证书校验通过（`0`），返回登录页或跳转 |
| 不带 token 调 `GET /api/deploy/environments` | `401` |
| 带全局 token 跑 `cyclops clusters` | 成功，列表为空 |
| 用错误的凭证连 `wss://cyclops.adventurer.tech/mqtt` | 握手成功，broker 回「未授权」。握手失败说明卡在入口上 |
| `kubectl -n cyclops get pvc` | 绑定在 `ceph-block` 上 |

第一条 curl 同时验证了你建的 DNS。浏览器登录我不做（不替你输密码），你登录一次看一眼即可，不作为通过条件。

### S3：stage 装 agent，用样例应用冒烟

用 API 登记集群 `k8s-stage`，装 agent，`CYCLOPS_PROTECTED_NAMESPACES` 加上 `cyclops`、`cyclops-uat`、`arc-runners`。

| 验证 | 通过标准 |
| --- | --- |
| `kubectl -n cyclops-agent get pods` 和 agent 日志 | Running，日志里连上了 broker，没有 `connection error` |
| `cyclops clusters` | `k8s-stage` 在线 |
| agent 日志里的公钥指纹，对比 API 返回的指纹 | 一致 |
| CLI 发布并部署 `sample-app` 到 `sample-app-smoke` | 部署状态 `succeeded`；`kubectl` 看到 Pod Ready |
| 通过 cyclops 取这个应用的日志 | 和 `kubectl logs` 的内容对得上 |
| 往受保护的 namespace（`cyclops-uat`）部署 | 被拒绝，集群里没有变化 |
| 重启 agent，期间下发一次部署 | 给出明确的失败提示；agent 回来后集群恢复在线 |
| 卸载 `sample-app` | 状态 `succeeded`；`helm list -n sample-app-smoke` 为空 |

卸载、断线这类有破坏性的检查只在样例应用上做，不在崇明上做。

### S4：stage 装崇明的认证

按 mekong-next 仓库的 `deploy/stargate-next/README.md`：建 namespace，装三个 release。chart 版本用生产 pudong-next 在跑的那个。两个密钥现场生成，同一份值留到 S5 录进 cyclops。

| 验证 | 通过标准 |
| --- | --- |
| `helm -n chongming-next list` | 三个 release 都是 `deployed` |
| `kubectl -n chongming-next get deploy stargate-next`、迁移 Job | Ready；Job 完成 |
| 集群内访问 `http://stargate-next:9527` 的健康检查 | 返回成功 |

### S5：用 cyclops 部署崇明

在 mekong-next 的工作区（PR #159 的分支）里用 CLI：签发 `mekong-next` 的应用 token（只勾 `k8s-stage`），录 4 个 Secret，发布版本并部署 `chongming`，镜像 tag 用 `3.2.0`。

| 验证 | 通过标准 |
| --- | --- |
| `cyclops secret list` | 4 个变量名都在（只有名字） |
| 部署结果 | `succeeded` |
| `helm -n chongming-next list` | 多出 `chongming-next`，带 `cyclops.36node.com/managed` 标记；三个 stargate release 没有变化 |
| `kubectl -n chongming-next get pods,cronjob` | admin-web、postgresql、redis Ready；迁移 Job 完成；6 个定时任务存在，车辆同步是挂起的 |
| `curl https://chongming-next.36node.com/` | 证书有效，返回登录页或跳转到登录（同时验证了第二条 DNS） |
| admin-web 的日志 | 没有连不上数据库、redis、stargate 的报错 |

### S6：逐项验证「能通过 cyclops 控制」

每一项都是：通过 cyclops 的 API 发起，再用 `kubectl --context z-aliyun-stage` 看实际效果。

| 项 | 做什么 | 通过标准 |
| --- | --- | --- |
| 状态 | 取应用的服务和实例 | 和 `kubectl get pods` 的名字、数量、就绪状态一致 |
| 日志 | 取 admin-web 的日志 | 和 `kubectl logs` 对得上 |
| 重启 | 重启 admin-web | Pod 换了新的，回到 Ready |
| 扩缩容 | admin-web 调到 2 再调回 1 | 副本数跟着变 |
| 定时任务 | 暂停再恢复一个 bus-job 任务 | CronJob 的 `suspend` 跟着变 |
| 改 Secret | 给 `POSTGRES_PASSWORD` 之外的一个变量重录同样的值，或加一个测试变量后重新部署 | Pod 上的 `secret-checksum` 注解变化，Pod 重启 |
| 新版本和回滚 | 发布一个只改无害 values 的新版本并部署，再回滚到上一个版本 | helm 的 revision 递增；回滚后渲染结果回到上一版 |
| 权限 | 用 `mekong-next` 的 token 部署 `sample-app` | 被拒绝 |
| 不越界 | 整个过程前后对比 | 三个 stargate release 的 revision 没变；stage 其他 namespace 没有新的 helm 记录 |

### S7：收尾

- 把过程中踩到的问题改进手册（控制端、agent、接入）。
- 在本文「实施记录」里逐项写结果：通过、没通过、没法验证的各是什么。
- 更新本机的 e2e 环境备忘里和真实集群有关的事实。

## 我验证不了的，会明确留给你

- **浏览器里的界面**：登录控制端、在界面上看崇明的应用详情页、在界面上录 Secret。我用 API 验证同样的功能，界面只请你看一眼。
- **登录崇明的页面**：要先在 stargate 里建第一个用户，建法没查清。这一项单独列为未完成，不算进这次的通过条件。
- **GitHub Action 触发部署**：runner 网络修好之前跑不了。这次用 CLI 部署，Action 留到 CI 恢复之后。

## 风险

- **控制端是单实例**：postgres、redis、EMQX 都是单副本。挂了的后果是不能下发新的部署，已经部署的应用不受影响。
- **镜像是本机构建的**，不是 CI 的产物。CI 恢复、合并发版之后要换成正式版本的镜像，控制端和 agent 一起换（协议带版本号，两边要一致）。
- **agent 绑定 `cluster-admin`**。它只执行固定的几种指令，也不接管不是它装的 release。stage 上不希望被碰的 namespace 已经加进保护名单。
- **WSS 是第一次真验证**：之前只在本机用明文验证过，最可能卡在 traefik 的 WebSocket 上。S2 有专门的一条检查。
- **崇明首次安装的时间窗口**：迁移 Job 是 helm hook，要在 300 秒内跑完，包含建卷和拉镜像。超时就再部署一次。

## 之后

1. 修好 runner 网络，让 CI 跑通；合并分支、发第一个正式版本，换掉本机构建的镜像。
2. 在 mekong-next 的 workflow 里加 action，改成推代码自动部署崇明。
3. 建崇明的第一个登录账号，接入业务数据。
4. cyclops 自己的 UAT 和 PR 预览改由控制端部署。
5. 启用网关，stage 的指标和日志进控制端。
6. 生产集群装 agent（之前要先收紧 agent 的 RBAC、换掉单实例的 postgres 和 EMQX）。

## 实施记录

### 2026-12-03

**根本问题：两个集群现在都访问不了境外的 HTTPS。** 从生产集群的 Pod 里测：`acme-v02.api.letsencrypt.org`、`api.github.com`、`www.cloudflare.com` 都是连接被重置，`www.aliyun.com`、`harbor.36node.com` 正常。stage 上 ARC 连不上 GitHub（CI 不跑）和生产上证书签不出来是同一个原因。

| 步骤 | 结果 |
| --- | --- |
| DNS | 完成。照 cluster 仓库 pudong-next 的做法用 `alidns` 模块加了两条 A 记录：`cyclops.adventurer.tech` → 生产入口，`chongming-next.36node.com` → stage 入口。从 stage 的 Pod 里访问 `cyclops.adventurer.tech` 能到控制端 |
| S1 | 通过。四个镜像 `pilot-a142868` 在 Harbor，都是 amd64。chart 加了 `postgres.storageClass`，不填时渲染不变 |
| S2 | 装上了，**证书没签出来**。其余验证见下 |
| S4 | 通过。`chongming-next` 里三个认证 release 都是 `deployed`，stargate-next 就绪（就绪检查是 `/health/ready`），迁移 Job 完成 |
| S3、S5、S6 | 没开始，等证书 |

S2 的验证：

| 验证 | 结果 |
| --- | --- |
| Pod | web、postgres、redis、emqx 都 Ready |
| PVC | 绑定在 `ceph-block` |
| 不带 token 调 `GET /api/deploy/environments` | `401`（经端口转发） |
| 带全局 token 调同一个接口 | `200`，列表为空（经端口转发） |
| 入口路由 | 直连入口地址、跳过证书校验：`/` 返回 307 到登录页 |
| WebSocket | 同样方式对 `/mqtt` 发升级请求，返回 `101` |
| 证书 | **没通过**。cert-manager 连不上 Let's Encrypt，Certificate 一直是 `Ready=False`；入口现在出的是 traefik 的默认证书 |
| 用错误凭证连 broker 得到「未授权」 | 没做，等证书 |

踩到的问题：

- **生产拉不到 `postgres:17`**（节点的镜像源里没有），values 里改成集群里已经在用的 `postgres:16-alpine`。chart 的默认值没改。
- 生产的 values 最终是：镜像 tag `pilot-a142868`，`postgres.image: postgres:16-alpine`、`storage: 10Gi`、`storageClass: ceph-block`，ingress `traefik`、`webHost: cyclops.adventurer.tech`、`tlsSecretName: cyclops-tls`、annotation `cert-manager.io/cluster-issuer: letsencrypt-alidns`。
- 崇明认证的密钥在 mekong-next 工作区的 `deploy/stargate-next/secrets.yaml`（没有提交，值是现场随机生成的，没有显示过）。

### 2026-12-03 晚：网络恢复之后

出境网络由另一个会话修好（集群出口网关上的代理换了订阅），证书在 21:34 签出。

| 步骤 | 结果 |
| --- | --- |
| S2 | 通过。证书 `Ready=True`；`https://cyclops.adventurer.tech/` 证书校验通过，跳到登录页；不带 token 的 API 返回 401；用错误凭证连 `wss://cyclops.adventurer.tech/mqtt`，broker 回 `Not authorized` |
| S3 装 agent | 通过。集群 `k8s-stage` 在线；agent 日志里的公钥指纹和 API 返回的一致；保护名单加了 `cyclops`、`cyclops-uat`、`arc-runners` |
| S3 冒烟 | **卡住**。发布成功；没录 Secret 时部署被拒绝并提示缺 `SAMPLE_TOKEN`；录入后部署，agent 拉 chart 时 Harbor 返回 401 |

卡住的原因：Harbor 的 `cyclops` 项目是私有的，agent 的 chart 原来没有配置 registry 登录的地方。stage 集群里也没有现成的 `dockerconfigjson` Secret（节点拉镜像用的是节点上的配置）。

过程中给 agent chart 补了两个参数：

- `protectedNamespaces`：额外的受保护 namespace。原来只能靠环境变量，chart 里没有入口。
- `registry.existingSecret`：拉 chart 用的登录 Secret，挂给 helm（`HELM_REGISTRY_CONFIG`）。还没有在集群里验证过。

还没做的：给 agent 一个 Harbor 的只读账号。之后重跑冒烟，再做 S5、S6。

### 2026-12-03 夜：S3 冒烟、S5、S6

registry 凭证：在 Harbor 建了机器人账号 `robot$cyclops-agent-stage`，只能拉 `cyclops` 和 `mekong-next` 两个项目；密码直接写进 stage 的 `cyclops-agent/cyclops-agent-registry`，agent 用 `registry.existingSecret` 挂上。

S3 冒烟（样例应用，namespace `sample-app-smoke`）：

| 验证 | 结果 |
| --- | --- |
| 没录 Secret 时部署 | 被拒绝，提示缺 `SAMPLE_TOKEN` |
| 部署 | `succeeded`；agent 用机器人账号拉到了 chart；2 个 Pod Ready |
| 状态 | cyclops 返回的实例名、数量、就绪状态和 `kubectl get pods` 一致 |
| 日志 | 和 `kubectl logs` 是同一批内容 |
| 受保护的 namespace（`cyclops-uat`） | 录 Secret 和部署都被拒绝；`cyclops-uat` 里的 release 没有变化 |
| agent 停掉时下发部署 | 集群显示离线，接口返回 409「集群 k8s-stage 的 agent 不在线」；agent 恢复后集群回到在线 |
| 卸载 | `succeeded`，namespace 里没有 helm release 了 |

S5 部署崇明（应用 `mekong-next`，版本 `3.2.0-pilot.1`，用只勾了 `k8s-stage` 的应用 token）：

| 验证 | 结果 |
| --- | --- |
| Secret | 4 个都显示已设置 |
| 部署 | `succeeded`，helm revision 1，release 带 `cyclops.36node.com/managed=true` |
| 工作负载 | admin-web、postgresql、redis Ready；迁移 Job 完成；6 个定时任务都在，车辆同步是挂起的 |
| 域名 | 证书 `Ready=True`；`https://chongming-next.36node.com/` 证书校验通过，落到登录页（200） |
| admin-web 日志 | 没有报错 |

S6 逐项控制（都是从 cyclops 的 API 发起，再用 `kubectl` 看集群）：

| 项 | 结果 |
| --- | --- |
| 状态 | 9 个工作负载和集群里一致 |
| 日志 | admin-web 的日志和 `kubectl logs` 一致 |
| 重启 | admin-web 的 Pod 换成了新的，回到 Ready |
| 扩缩容 | `spec.replicas` 1 → 2 → 1 |
| 定时任务 | `bus-job-status-snapshot` 的 `suspend` false → true → false |
| 改 Secret | 把一个变量改成测试值后重新部署：`secret-checksum` 注解变了，Pod 重启，Pod 里的值是新值（比对哈希）。再改回原值：校验值和 Pod 里的值都回到原样 |
| 新版本和回滚 | 发布 `3.2.0-pilot.3`（多一个环境变量）并部署，Pod 里出现该变量；再部署回 `3.2.0-pilot.1`，变量消失。helm revision 逐次递增 |
| 权限 | 用 `mekong-next` 的 token 部署 `sample-app`：403 |
| 不越界 | 三个 stargate release 的 revision 始终是 1；当天 stage 上有变动的 helm release 只有 `chongming-next` 里的四个和 `cyclops-agent` |

没有验证的：

- 浏览器里的界面（控制端登录、应用详情页、界面上录 Secret）。
- 登录崇明的页面。第一个账号的建法和脚本在 mekong-next 的 PR 里，没有对真实环境跑过。
- GitHub Action 触发部署。
- `mekong-next` 的 token 部署到没勾选的集群：现在只有一个集群，测不了。

发现的问题和留下的东西：

- **日志、重启这些接口里的服务名是工作负载的实际名字。** 样例应用的 `cyclops.yaml` 写的是 `sample-app`，而 chart 生成的 Deployment 叫 `sample-app-smoke`，用声明的名字取日志会得到「服务不属于这个应用」。已修：样例 chart 的资源名固定为 `sample-app`，不再带 release 名；接入手册里写明了这条规则。在 stage 上重跑过，按 `sample-app` 取日志和扩缩容都成功。本机的 e2e 脚本同步改了，但没有重跑。
- **`set` 传的值会被 profile 里的同名值盖住**（文档里写了的优先级）。第一次测「新版本」时改的是 profile 已经设了的 `TITLE`，没有生效，换成 profile 没设的变量才对。
- stage 上的 namespace `sample-app-smoke` 已删除；cyclops 里留下了测试用的版本 `3.2.0-pilot.2`、`3.2.0-pilot.3`、样例应用的两个版本，以及一个从没成功过的 profile `prot`。
- 现在线上跑的是 `3.2.0-pilot.1`，helm revision 7。
