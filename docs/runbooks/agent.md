# 安装和管理 agent

每个 K8s 集群装一个 agent。agent 主动连 cyclops 的 MQTT 入口，集群不需要开放任何入站端口。设计见 [ADR-0002](../adr/0002-declarative-deploy-with-agents.md) 和 [ADR-0003](../adr/0003-k8s-only-action-trigger-secrets.md)。

## 1. 在 cyclops 里登记集群

「集群监控」页面点「登记集群」，填集群 id（如 `k8s-prod`、`dengbao-01`），得到这个集群的 agent 凭证。**凭证只显示一次**，丢了就进这个集群的「接入」页点「重新签发凭证」（旧凭证立即失效）。

也可以用 API（需要全局 token）：

```bash
curl -X POST "$CYCLOPS_URL/api/deploy/environments" \
  -H "authorization: Bearer $CYCLOPS_ADMIN_TOKEN" -H "content-type: application/json" \
  -d '{"id":"k8s-prod"}'
```

## 2. 安装 agent

在目标集群里：

```bash
helm upgrade --install cyclops-agent oci://registry-1.docker.io/36node/cyclops-agent-chart \
  -n cyclops-agent --create-namespace \
  --set envId=k8s-prod \
  --set mqtt.url=wss://<mqtt 域名>/mqtt \
  --set mqtt.password=<凭证>
```

装好后集群在「集群监控」里显示在线。

agent 用这个凭证在 `https://<mqtt 域名>/api/agent/mqtt-token` 换 MQTT token（cyclops 的 chart 已经把这个路径挂在 MQTT 入口上），不用额外配置。控制端还是旧版本（这个地址返回 404）时，agent 直接用凭证连接。

### 集群的默认仓库凭证（可选）

agent 用 helm 从 OCI registry 拉应用的 chart。registry 的项目是私有的话，先在 agent 的 namespace 里建一个登录用的 Secret（用只读账号），安装时加 `--set registry.existingSecret=<名字>`：

```bash
kubectl -n cyclops-agent create secret docker-registry cyclops-agent-registry \
  --docker-server=harbor.36node.com --docker-username=<只读账号> --docker-password=<密码>
```

没有配置时，部署会失败并提示 `unauthorized to access repository`。

这是整个集群共用的凭证。用户也可以在管理后台「凭证与 Secrets」里给自己的命名空间加仓库凭证：存在那个命名空间的 Secret `cyclops-registry-credentials` 里，chart 地址里的仓库地址和它完全相同时优先用它（agent 把这一条写成只有自己能读的临时文件，用 `--registry-config` 交给 helm，用完删除），匹配不到才用这里配的。

### 核对公钥指纹

agent 首次启动时生成一对密钥，用来接收应用的 Secret（见[应用部署](../architecture/deploy/overview.md#secret)）。核对两边显示的指纹一致，再往这个集群录入 Secret：

```bash
kubectl -n cyclops-agent logs deploy/cyclops-agent | grep 公钥指纹
```

和这个集群「接入」页里的「公钥指纹」比较。不一致说明 cyclops 记下的不是这个 agent 的公钥，不要录入。

## 3. 采集指标和日志（可选）

前提：控制端启用了网关（见[控制端安装手册](./control-plane.md)）。数据怎么走见[观测数据通道](../architecture/deploy/observability.md)。

**先看这两条**：

- 控制端要先设置 `CYCLOPS_LOCAL_CLUSTER_ID`（见[控制端安装手册](./control-plane.md)），监控页面才按集群查询。没设置时，这个集群的数据进到控制端查询的那个 Prometheus 之后，概览、节点页面会把它和原有的机器混在一起显示。
- 管理集群（控制端查询的那个 Prometheus 所在的集群）不要启用 Alloy：它的机器已经被 Prometheus 直接采集了，再上报一份会被算两次。

在安装命令上加：

```bash
  --set gateway.url=https://<mqtt 域名> \
  --set alloy.enabled=true
```

每个节点会多一个 Alloy（DaemonSet），用自己的只读账号，采集机器指标、容器指标和 Pod 日志。

- 只想上报一部分 namespace 的容器指标和日志时，加 `--set 'alloy.namespaces=u-.*'`（正则，整串匹配；留空是全部）。机器指标不受这个选项影响。
- Alloy 镜像约 900MB，默认从 Docker Hub 拉。集群拉 Docker Hub 慢时，先把镜像同步到自己的仓库，再用 `--set alloy.image.repository=<仓库>/alloy` 指过去，否则 DaemonSet 会长时间停在 `PodInitializing`。

只填 `gateway.url` 而不启用 Alloy 时，agent 只开转发端口（9095），可以让已有的采集器往里写。

确认数据到了：在 Prometheus 里查 `up{cluster="<集群 id>"}`，在 Loki 里查 `{cluster="<集群 id>"}`。

## 4. agent 能做什么、不能做什么

- 只执行固定的几种指令：部署、卸载、查状态、日志、describe、重启、扩缩容、暂停 CronJob、读 chart 默认 values、列 chart 版本（直接问仓库的标签列表接口，只读）、设置和删除应用的 Secret、列出 / 设置 / 删除命名空间的共享 Secrets（`shared-secrets`）和仓库凭证（`cyclops-registry-credentials`）。设置和删除仓库凭证、以及每次部署前，agent 会改这个命名空间 `default` 服务账号的 `imagePullSecrets`，只增删 `cyclops-registry-credentials` 这一项。没有执行任意命令的入口，也没有读出 Secret 值的指令。
- 日志、重启这类操作只能针对 cyclops 部署的应用里的服务和实例。
- 不能部署到 `kube-system`、`kube-public`、`kube-node-lease` 和 agent 自己所在的 namespace（安装时用 `--set 'protectedNamespaces={ns1,ns2}'` 加更多）。
- 不接管别的工具装的 release：同名 release 已经存在、但没有 `cyclops.36node.com/managed=true` 标签时，部署和卸载都会被拒绝。确实要接管时，由人给这个 release 最新一版的 Secret 打上两个标签：`kubectl -n <namespace> label secret -l owner=helm,name=<release>,status=deployed cyclops.36node.com/managed=true cyclops.36node.com/agent=<agent 所在 namespace>`。
- 只管自己部署的 release：一个集群里装了多个 agent 时，每个 agent 只发现、只操作带自己 `cyclops.36node.com/agent` 标签的 release，别的 agent 的同名 release 会被拒绝。早先部署、没有这个标签的 release 归 `cyclops-agent` namespace 里的 agent，下次部署时补上标签。
- broker 按 token 里的授权限制 topic：一个集群的 agent 收不到、也发不出别的集群的消息。
- agent 目前绑定 `cluster-admin`（要能在任意 namespace 装任意 chart）。

## 5. 吊销和升级

- 吊销后网关最多晚 1 分钟才拒绝这个集群的指标和日志。
- **吊销**：这个集群的「接入」页里点「吊销」。之后这个凭证换不到新的 MQTT token，cyclops 也立刻停止向该集群下发指令、丢弃它的上报。agent 手里的 token 最晚 25 小时后到期，broker 随之断开；需要立刻断开时在 EMQX 上踢掉对应的连接或直接停掉 agent。
- **升级**：先升 cyclops，再升 agent。协议带版本号，版本不一致时 agent 会拒绝指令并说明原因，不会执行。

## 6. 集群密钥

- 私钥在 `cyclops-agent` namespace 的 Secret `cyclops-agent-keypair` 里，agent 重启、升级都沿用。`helm uninstall` 不会删它。
- **轮换**：删掉这个 Secret 再重启 agent，agent 会生成新的一对并上报，指纹随之变化。已经写进集群的应用 Secret 不受影响（没有任何地方存着旧密文）。应用 Secret 的校验值会变，所以轮换后第一次部署会让用到 Secret 的 Pod 重启一次。
- **集群重建**：应用的 Secret 只存在集群里，cyclops 没有副本。集群重建后要重新录入；需要能恢复的话，按集群自己的备份方案备份各应用 namespace 里的 `<release>-cyclops-secrets`。
- 界面提示「agent 还没有上报公钥」：agent 版本太旧，或者它没有权限在自己的 namespace 里读写 Secret（看 agent 启动日志）。

## 7. 排查

| 现象 | 看哪里 |
| --- | --- |
| 集群一直离线 | agent 启动日志：「cyclops 拒绝了这个 agent 凭证」是凭证不对或已吊销；「换 MQTT token 失败」是到 `https://<mqtt 域名>/api/agent/mqtt-token` 不通；`connection error` 加连接超时是出站到 MQTT 入口不通 |
| 部署提示「指令没有送达 agent」 | 下发后 30 秒内 agent 没有确认，多半是 agent 正在重启，重试即可 |
| 部署提示「MQTT broker 未连接」 | cyclops 自己连不上 EMQX |
| 录入 Secret 提示「解不开」 | 页面打开之后 agent 的密钥换过，刷新页面再录；或者录入的机器和集群的时钟相差超过几分钟 |
| 部署提示「缺少 Secret」 | 版本在 `cyclops.yaml` 里声明了这些变量，但目标集群里还没有设置。在应用详情页的「Secret」里录入后重新部署 |
| 应用状态显示「状态未知」 | 90 秒内没有收到 agent 上报：集群离线，或 agent 查询集群失败（看 agent 日志） |
