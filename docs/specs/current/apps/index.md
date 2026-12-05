# 应用管理（界面上创建的应用）

本文定义管理后台「应用管理」当前的产品行为和验收标准。模型和取舍见 [ADR-0004](../../../adr/0004-app-is-a-chart-in-a-namespace.md)，实现见[应用部署](../../../architecture/deploy/overview.md)。

## 概念

- **应用**：一个 helm chart 在一个集群的一个命名空间里的一次安装。id 是 `app_` 加 6 位小写字母数字，名称可以重名；release 名是 `<名称>-<id 后 6 位>`，创建后不变。
- **命名空间**：隔离和权限的单位。每个账号在每个集群有一个个人命名空间 `u-<账号>`；共享命名空间由平台运维在集群页创建并指定账号。
- **角色**：平台运维（角色里有 `admin`）能看集群监控、管理命名空间；普通用户只看到应用管理、凭证与 Secrets、镜像仓库。

## 行为

| 场景 | 行为 |
| --- | --- |
| 应用列表 | 只列出当前账号能用的命名空间里的应用，显示状态、集群 / 命名空间、当前版本、最近操作 |
| 新建 | 填名称、chart 地址（`oci://`）、集群和命名空间、Helm values。名称最多 40 个字符（chart 自己对 release 名长度有要求时以 chart 为准，比如 bus-chart 的定时任务要求 release 名不超过 21 个字符）。填了首次部署的版本就创建并部署，不填只登记 |
| 配置 | Helm values 是 YAML 原文。保存不影响正在运行的版本；「保存并部署」用当前版本重新部署 |
| Secrets | 值在浏览器里用集群公钥加密后写进集群的 `<release>-cyclops-secrets`，cyclops 不保存、也读不出值。首次部署前就可以录入。登记了名字之后，部署时把 Secret 名填进 values 的 `cyclops.secretName` |
| 仓库凭证 | 在「凭证与 Secrets」里按「集群 × 命名空间」保存：仓库地址（主机名，可带端口）、用户名、密码或令牌。密码在浏览器里加密，存进命名空间里的 Secret `cyclops-registry-credentials`。agent 拉 chart（部署前检查、部署、读默认 values）时，chart 地址 `oci://` 后的第一段和某条凭证的仓库地址完全相同才带上它，否则按 agent 自己的配置或匿名拉取。只用于拉 chart，不用于拉镜像 |
| 共享 Secrets | 同一页的另一个标签页。名称和值存进命名空间里的 Secret `shared-secrets`，应用在 Helm values 里按这个 Secret 名引用。改动后引用它的应用要重启才用上新值，cyclops 不自动重启。「提到它的应用」按应用的 values 里有没有出现这个名字判断，只作参考 |
| 凭证与 Secrets 的状态 | 「已设置」以 agent 当场返回的为准；agent 不在线时只列出登记过的名字，状态显示「未知」，不能修改。集群里已有同名但不是 cyclops 建的 Secret 时拒绝写入，不覆盖 |
| 部署 | 在「版本」里选或填 chart 版本。agent 先用 `helm template` 检查 chart 约束，不通过就拒绝并说明哪一条，集群里不产生变化 |
| chart 约束 | 只能有命名空间级资源；资源不能写别的命名空间；资源名以 release 名开头 |
| 回滚 | 在操作记录里选一条成功的部署，按当时的 chart 版本和 values 重新部署，并把「配置」里的 values 改回去 |
| 服务 | 列出 release 里的工作负载和实例，可以看日志和详情、重启、停止和启动（副本数改成 0 / 1）；定时任务可以暂停和恢复 |
| 监控 | CPU、内存、重启次数、网络，按 `cluster` + `namespace` + release 前缀查询；范围 1 小时 / 6 小时 / 24 小时 / 7 天 |
| 警报 | 列出正在触发、且标签落在这个应用的命名空间和 release 上的警报；没有时显示空状态 |
| 卸载和删除 | 卸载执行 `helm uninstall`，应用的 Secret 保留，数据卷按 chart 的设置处理；应用卸载后才能删除登记 |

## 已知限制

- chart 版本列表只对平台自己的镜像仓库（Harbor）里、已配置读取的项目可用，其余仓库要手填版本号。
- 仓库凭证只管拉 chart；拉私有镜像的凭证仍由 chart 自己的 `imagePullSecrets` 处理。
- agent 仍以 `cluster-admin` 执行 helm，隔离靠部署前检查；改成按命名空间受限的身份是下一步。
- 监控和日志依赖目标集群启用了 Alloy 采集（见 [agent 手册](../../../runbooks/agent.md) 第 3 节）。
