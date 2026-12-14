# 生产部署声明迁移与收尾清单

部署声明和 CI 已迁移。2026-12-13 已按浦东、友缘的顺序完成生产切换。2026-12-14 已发布包含旧入口和旧表清理的 Cyclops `v0.12.0`，生产控制端及其数据库已完成升级。

## 1. 迁移生产部署声明

- [x] Cyclops Action 按 `target` 读取 `.cyclops/<目标>/env.yaml` 的 `cluster`、`namespace` 和 `name`，并传入同目录的 `values.yaml`。Action 校验目标名和路径，拒绝缺项或与显式目标参数混用。
- [x] CLI 支持 `cyclops deploy --name …`，本地显式传集群、命名空间、应用名、chart 版本和 `--values-file`。API 按个人令牌范围与账号的命名空间权限授权。
- [x] 浦东使用 `.cyclops/pudong/`，友缘使用 `.cyclops/prod/`，都包含 `env.yaml` 和 `values.yaml`。目标分别为 `k8s-prod/pudong-next/pudong-next` 和 `k8s-prod/youyuan-next/youyuan-next`（集群、命名空间、应用名）。沿用现有资源名称及集群内 Secret 引用。
- [x] 两个 `Deploy production` workflow 保持 `workflow_dispatch`，从 `main` 手动选已发布的正式 chart 版本，使用 `production` 环境的 `CYCLOPS_TOKEN`。浦东传 `target: pudong`，友缘传 `target: prod`。Release CI 负责发布镜像和 chart。
- [x] 验证 Action 解析结果与迁移前一致，CLI 和 CI 能定位同一个应用。两套生产配置已做 `create-only` 和 Helm dry-run。命名空间越权由自动化测试验证，生产未使用越权令牌发出测试请求。
- [x] 生产切换前记录 Helm revision、比对资源名称和持久卷设置、检查新声明引用的 Secret。从公网确认两套生产登录入口，并用客户端证书验证友缘生产只读查询。
- [x] 浦东生产从 revision 9 接管为 revision 10，chart 保持 `4.0.0`。见 [Cyclops 浦东应用](https://cyclops.adventurer.tech/apps/app_uztuqm)。[手动部署](https://github.com/36node-mekong/mekong-next/actions/runs/49064201772)成功。入口返回 HTTP 200，迁移 Job 成功，三个 TBox 副本均就绪并确认 MQTT 订阅，存量 PVC 绑定保持一致，切换后的状态快照任务成功。
- [x] 浦东验收通过后，友缘生产从 revision 19 接管为 revision 20，chart 从 `3.13.0` 切到 `3.13.1`。[手动部署](https://github.com/36node-mekong/youyuan-next/actions/runs/49064392844)成功。入口返回 HTTP 200，迁移 Job 成功，maint-admin 和 maint-worker 已就绪，`3.13.1` 的首轮排程任务成功。业务库和只读副本的存量 PVC 绑定保持一致，切换前后的生产只读查询均通过。见 [Cyclops 友缘应用](https://cyclops.adventurer.tech/apps/app_keqk2v)。

### 迁移记录

- Cyclops Action 和 CLI 已发布为 [v0.11.0](https://github.com/36node/cyclops/releases/tag/v0.11.0)。生产声明和手动 workflow 分别合并到 [Mekong #179](https://github.com/36node-mekong/mekong-next/pull/179) 和 [友缘 #231](https://github.com/36node-mekong/youyuan-next/pull/231)。
- 浦东声明目录从 `prod` 改名为 `pudong`，Action 解析后仍定位到原应用，CI 通过后合并，未触发生产部署。见 [Mekong #182](https://github.com/36node-mekong/mekong-next/pull/182)。
- 崇明和 Mekong PR 声明见 [Mekong #180](https://github.com/36node-mekong/mekong-next/pull/180)。[崇明首次部署](https://github.com/36node-mekong/mekong-next/actions/runs/49060320556)成功。Mekong PR 已补齐运行和初始化凭据，验证部署和关闭清理后已开启常规预览。见 [Mekong #181](https://github.com/36node-mekong/mekong-next/pull/181) 和 [PR 清理](https://github.com/36node-mekong/mekong-next/actions/runs/49114611157)。
- 友缘 UAT、PR 已迁移到各自命名空间。见 [友缘 #232](https://github.com/36node-mekong/youyuan-next/pull/232)、[UAT 部署](https://github.com/36node-mekong/youyuan-next/actions/runs/49058987240)和 [PR 清理](https://github.com/36node-mekong/youyuan-next/actions/runs/49058987284)。
- 数据库对外通道仍由 Cluster 管理。[Cluster #197](https://github.com/36node/cluster/pull/197) 记录了应用切换时保留的资源和前后复测步骤。

## 2. 收尾清理

- [x] 核对 Cyclops、Mekong、友缘和 Cluster 主分支的 workflow 与脚本。2026-12-13 晚间盘点时，生产控制端近 72 小时没有新增旧格式发布或部署记录；现有访问日志不足以核对临时脚本的只读请求。
- [x] 验证 stage 的 Cyclops、Mekong 和友缘预览。友缘旧 UAT 已清理，旧 CephFS PV 已保留，新 UAT 的外部只读通道已复测。见 [Cyclops #67](https://github.com/36node/cyclops/pull/67)、[Mekong #181](https://github.com/36node-mekong/mekong-next/pull/181) 和 [友缘 #232](https://github.com/36node-mekong/youyuan-next/pull/232)。
- [x] E2E 2、3、4、6 已迁到按名称部署，通过本机 OrbStack 验证。示例、帮助和用法已更新，旧声明文件、Action 参数以及 CLI 的 `release`、`deploy --app/--profile`、`apply` 和 Secret 的旧定位方式已删除。见 [Cyclops #68](https://github.com/36node/cyclops/pull/68)。
- [x] 删除没有已知调用方的旧 HTTP 入口，包括版本、部署列表与提交、目标列表与操作、变量、Secret 和应用令牌签发与吊销。保留部署状态和日志查询、后台操作及历史记录。见 [Cyclops #69](https://github.com/36node/cyclops/pull/69)。
- [x] 吊销生产最后一个旧应用令牌（Mekong），已确认剩余 0 个，历史发布和部署条数保持一致。移除旧令牌鉴权和后台管理入口，保留个人令牌和全局令牌的现有权限。见 [Cyclops #70](https://github.com/36node/cyclops/pull/70)。

## 3. 联合验收

- [x] 只读核对友缘生产只读副本。切换后的首轮计划同步于北京时间 2026-12-14 02:30 启动，`readonly-replica-sync-29953110` 于 02:34 成功完成。未手动触发同步。
- [x] 在 stage 用同一个构建 `0.11.0-sha-db22406` 验收 #68、#69、#70。本地 CLI 和 CI 都从 `db22406` 构建，通过 `cyclops-uat.36node.com` 操作隔离的测试命名空间。
  - 本地 CLI 部署成功，工作负载就绪。个人令牌允许在自己的命名空间部署，跨命名空间部署返回 403，跨命名空间查询部署返回 404。
  - [测试 PR #72](https://github.com/36node/cyclops/pull/72) 的 [CI 预览](https://github.com/36node/cyclops/actions/runs/49188402856) 和 [关闭清理](https://github.com/36node/cyclops/actions/runs/49188538351) 均成功。验证了工作负载就绪，清理后应用记录、Helm release、Pod 和 PVC 均已移除，命名空间按现有行为保留。
  - 浏览器验证两处后台接入页，旧应用令牌入口已移除，agent 凭证入口及旧应用历史入口仍可访问。
  - 部署状态和执行日志能用授权个人令牌或全局令牌查询。全局令牌能查工作负载日志，个人令牌访问该接口返回 403，旧应用令牌格式访问保留的两个查询接口均返回 401。

## 4. 数据库清理验收

- [x] 核对旧结构的读写路径并编写 SQL migration。仅删除空的 `AppToken` 表、旧仓库绑定字段和旧命名空间分类。已在隔离数据库验证存量令牌会阻止迁移。见[迁移说明](../../runbooks/database-migrations.md#退役旧部署结构)。
- [x] Stage 备份在隔离数据库中完成恢复和升级演练。对比确认历史发布、部署、执行日志、审计、应用现用字段和命名空间权限保持原样。
- [x] 2026-12-14 在 stage 停掉旧 web 实例并备份，部署 `0.11.0-sha-c9eb54b`（Helm revision 29）。数据库迁移成功，库中其他已执行的迁移保留。历史记录指纹一致，部署状态、执行日志、应用列表和命名空间页面复测通过。见 [Cyclops #73](https://github.com/36node/cyclops/pull/73) 和[构建 CI](https://github.com/36node/cyclops/actions/runs/49266480193)。

## 5. 发版和生产迁移

- [x] 2026-12-14 发布 [Cyclops v0.12.0](https://github.com/36node/cyclops/releases/tag/v0.12.0)。已从 Docker Hub 拉取并渲染正式 Chart，确认 admin、agent、gateway 三个镜像的版本。npm CLI 已从公开 registry 安装并运行 `cyclops --help`，`latest` 已更新。GitHub Action 的 `v0.12.0` 和 `v0` 均指向发布提交。见[发版 PR #74](https://github.com/36node/cyclops/pull/74)和[发布工作流](https://github.com/36node/cyclops/actions/runs/49289603062)。
- [x] 在隔离数据库恢复生产备份并演练升级。停旧 web 实例后留存最终备份，校验通过。生产控制端从 `0.10.0` 升级到 `0.12.0`（Helm revision 21 → 22），`20261214040541_retire_legacy_deploy_schema` 执行成功。从停止旧控制端到健康检查恢复共 70 秒。
- [x] 核对生产迁移前后的数据。发布、部署、执行日志和审计记录的指纹一致，应用现用字段和命名空间权限保持原样。历史部署状态和日志查询通过，`k8s-prod` 和 `k8s-stage` agent 均在线。控制端切换当时没有触发浦东或友缘部署。
- [x] 复核切换后的浦东手动生产部署。北京时间 2026-12-14 21:20，现有 `v0.11.0` Action 和 CLI 通过升级后的控制端将浦东部署到 chart `4.0.3`（Helm revision 13），执行成功。见[浦东生产部署](https://github.com/36node-mekong/mekong-next/actions/runs/49295743813)。

## 6. 后续观察

- [ ] 在友缘下次正常的手动生产部署时，核对部署结果和日志。控制端升级后尚无友缘生产部署记录，无需为验收单独触发。
- 浦东和友缘生产 workflow 当前均固定使用 `v0.11.0` Action 和 CLI，按目标部署路径仍可用。更新固定版本可跟随各应用日常维护，生产继续手动触发。

历史设计见 [仓库声明部署](../../adr/0002-declarative-deploy-with-agents.md) 和 [按名称部署](../../adr/0006-ci-applies-apps-by-name.md)。
