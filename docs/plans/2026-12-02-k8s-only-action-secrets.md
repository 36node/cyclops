# 实施计划：只支持 K8s、Action 触发、Secret 管理、多集群界面

落实 [ADR-0003](../adr/0003-k8s-only-action-trigger-secrets.md)。现状见 [应用部署](../architecture/deploy/overview.md) 和 [观测数据通道](../architecture/deploy/observability.md)。

## 目标

做完之后，一个应用从提交到上线是这样的：

```text
应用仓库 push ─▶ GitHub Actions：构建镜像 ─▶ cyclops action（集群、profile、镜像 tag）
                                                   │ 部署 API（应用 token，限定可部署的集群）
                                                   ▼
                          cyclops ──MQTT──▶ 目标集群的 agent ──▶ helm upgrade --install
                          （Secret 在这里）              （把 Secret 写成 K8s Secret）
```

也可以在 cyclops 界面里选版本、选集群手动部署。

## 阶段

按这个顺序做，每个阶段一个提交，做完跑 `just check` 和对应的 e2e。

### K1 去掉 docker / compose

- 删除：`apps/agent/src/executors/compose.ts`、`apps/agent/compose.yaml`、`apps/agent/alloy/`、`apps/sample-app-compose`。
- `@repo/agent-protocol`：manifest 和指令里去掉 compose 类型，`type` 只剩 `helm`。agent 去掉 `CYCLOPS_AGENT_MODE`。
- `apps/cli`：去掉 compose 的打包分支。
- `services/deploy`、admin：去掉按类型区分的分支（登记环境时不再选类型、镜像引用的 compose 解析等）。
- 数据库：`DeployType` 枚举保留 `COMPOSE` 值，不再写入。
- agent 镜像去掉 docker CLI。
- e2e：去掉 `local-docker` 环境。阶段 4、5 里「两个环境互相不能冒充」的用例需要第二个环境，改成在本机集群里再登记一个只用来测凭证的环境。
- **完成标准**：`git grep -i compose` 在 `apps/`、`services/`、`packages/` 里只剩本地开发用的 `compose.dev.yaml` 相关内容；`just e2e 0`–`5` 通过。

### K2 「环境」改叫「集群」

- 只改对人可见的名字：界面文案、文档、术语表、CLI 和 action 的参数（`--cluster`，`--env` 保留为别名）。
- 代码里的标识符、数据库表（`Environment`）、API 路径、MQTT topic（`cyclops/env/<id>/…`）不动：改了要迁移数据并同时升级所有 agent，没有收益。
- **完成标准**：界面和文档里不再出现「环境」指代集群的用法；术语表有一条说明「集群在代码里叫 environment」。

### K3 应用 token 限定集群

- `AppToken` 增加「允许部署到的集群」列表，签发时必须选，至少一个。集群现在写在应用仓库的 workflow 里，token 是唯一的限制，所以不提供「不限」。
- 已签发的应用 token 没有这个列表，一律视为不能部署，需要重新签发（现在还没有线上在用的 token）。
- 部署 API 校验：token 不允许的集群返回 403。发布版本不受集群限制。
- **完成标准**：`just e2e 4` 增加一条「token 部署到未授权的集群被拒绝」。

### K4 Secret

- **数据模型**：新表，按部署目标（应用 × 集群 × profile）存一组键值，和现有的变量覆盖（`TargetConfig`）同一个粒度。值用 AES-256-GCM 加密，密钥来自环境变量，放在 chart 的 Secret 里（和其他密钥一样首次安装时生成、卸载时保留）。**密钥丢了，所有 Secret 都要重新录入。**
- **声明**：`.cyclops/cyclops.yaml` 里用 `secrets: [DATABASE_URL, …]` 列出需要的变量名。发布版本时记下来。
- **界面**：应用详情页（集群 × profile）里多一栏 Secret。只能设置和删除，看不到已有的值，只显示「已设置 / 未设置」和最后修改时间、修改人。
- **部署**：
  - 声明了但没设置的 Secret，部署前就拒绝，并说明缺哪几个。
  - cyclops 解密后随部署指令下发给 agent。agent 先确保 namespace 存在，在里面创建或更新 K8s Secret `<release>-cyclops-secrets`，再执行 helm。名字不用 `<release>-secrets`：cyclops 自己的 chart 已经有一个叫这个名字的 Secret。
  - cyclops 往 values 里注入两个值：`cyclops.secretName`（chart 用 `envFrom` 引用）和 `cyclops.secretChecksum`（内容的摘要，chart 放进 Pod 的 annotation）。只改 Secret 再部署时，摘要变了 Pod 才会重启；不放这个 annotation 的 chart 要自己重启。样例应用里给出写法。
  - 卸载时 agent 在 `helm uninstall` 之后删除这个 Secret（它不属于 release，helm 不会删）。
- **PR 预览**：每个 PR 一个 profile，是发布版本时用 `alias` 从 `preview` 复制出来的。现在这个复制在 CLI 里完成，cyclops 不知道 `pr-12` 来自 `preview`。要让版本记录下每个 profile 的来源，部署时没有自己的 Secret 就用来源 profile 的。
- **不能泄露**：部署记录、agent 日志、审计日志、API 返回里都不出现值；MQTT 指令的 topic 只有对应集群的 agent 能订阅（现有 ACL 已经保证）。
- **完成标准**：单元测试覆盖加解密和「缺 Secret 拒绝部署」；`just e2e 2` 里样例应用通过 Secret 拿到一个值，只改 Secret 再部署后 Pod 拿到新值，卸载后 Secret 不在了，并断言部署记录和日志里搜不到这个值；`just e2e 3`（cyclops 部署自己）仍然通过。

### K5 cyclops action

- 一个 composite action，放在本仓库 `.github/actions/deploy/`，内部调用 CLI 镜像。输入：`url`、`token`、`cluster`、`profile`、`version`、`set`（多行 `key=value`，用来传镜像 tag）、`wait`；输出：部署 id 和结果。
- 把一个 PR / 分支部署成独立实例的用法（`alias`）也做成输入，本仓库的 CI 改用这个 action，去掉 workflow 里手写的 `docker run`。
- 文档：一页「怎么给应用接入 cyclops」，从写 `.cyclops/` 到加 workflow。
- **完成标准**：本仓库的 `ci.yml`、`pr-clean.yml` 用上这个 action。在真实的 CI 上跑通需要先有控制端，本地只能做到语法检查和用 `act` 之外的方式验证脚本逻辑。

### K6 多集群界面

- **总览页**：每个集群一张卡片，显示在线状态、节点数、CPU 和内存用量、告警数。只有一个集群时直接进这个集群。
- **应用列表**：一行一个应用，每个集群一列，显示版本和状态。
- **监控和资源页按当前集群查询**（ADR-0002 第 8 条）：所有 PromQL / LogQL 加 `cluster` 条件，三份 PromQL 映射文档同步改。
- **前提**：管理集群自己的数据现在没有 `cluster` 标签（由集群里的 Prometheus 直接采集，不经过网关）。要给它配一个 `external_labels` 或者在查询层把「没有标签」当成管理集群。倾向前者，需要改集群仓库里 Prometheus 的配置。
- **完成标准**：本机用两个带不同 `cluster` 标签的数据源验证切换；每个页面在「全部集群」和单个集群下都截图核对。

### 不在这次范围内

- Kustomize（ADR-0003 第 2 条）。
- 另外两台机器装 K3s：集群仓库的事。装好后按 [agent 手册](../runbooks/agent.md) 接入。
- 大模型辅助诊断。
- [迁移计划](./2026-11-25-migrate-and-retire-runner.md)里还没做的：线上应用迁移、UAT 切换、装控制端。

## 需要确认的

1. **action 放哪。** 放在本仓库，其他仓库用 `uses: 36node/cyclops/.github/actions/deploy@<版本>`，前提是这个仓库对组织内的其他仓库开放 Actions 访问。另一种是单独建一个 `cyclops-action` 仓库。倾向先放本仓库。
2. **action 怎么拿到 CLI。** 用 CLI 镜像的话，调用方的 runner 要能登录 Harbor 拉镜像。倾向这样做（和现在一致）；如果希望不依赖 Harbor，就要把 CLI 发成单文件放到 GitHub Release。
3. **Secret 的粒度。** 计划里是按「应用 × 集群 × profile」。如果希望同一个应用在多个集群共用一份，需要多一层「应用级默认值」。倾向先不做。
4. **action 用哪个版本的 CLI。** 倾向 action 的版本和 CLI 镜像的版本一一对应（`@v1.2.0` 就用 `cli:1.2.0`），不提供单独的输入。
5. **CI runner 能不能把工作目录挂进容器。** action 内部是 `docker run -v "$PWD:/work"`，这一步在 ARC 的 runner 上还没实际跑过。跑不通的话要改成把 CLI 发成单文件直接执行（同第 2 条）。
6. **另外两台机器是一个集群还是两个。** K3s 的高可用需要 3 个 server 节点（或外部数据库）。两台机器要么组成「1 个 server + 1 个 agent」的一个集群（server 那台挂了集群就不可用），要么各自一个单节点集群（登记成两个集群，应用各部署一次）。两种都不能互为备份，这个要在装之前定。

## 风险

- K1 删掉的代码里有上一轮刚做的 docker 主机采集，属于返工，量不大。
- K4 是这次唯一涉及敏感数据的部分，下发路径上 broker 能看到明文（ADR-0003 后果一节）。如果以后要去掉这个信任假设，要改成用 agent 的公钥加密。
- K6 的查询改动面最大（概览、节点、存储、告警、日志都要过一遍），而且依赖管理集群的数据带上标签，这一步要改 cyclops 之外的配置。
