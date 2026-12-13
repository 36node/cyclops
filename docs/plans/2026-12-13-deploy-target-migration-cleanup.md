# 生产部署声明迁移与收尾清单

部署声明和 CI 已迁移。2026-12-13 已按浦东、友缘的顺序完成生产切换。下一步迁移剩余内部调用方，再清理旧格式。Cyclops 尚未对外正式发布，已确认迁完的内部调用无需长期保留兼容层。

## 1. 迁移生产部署声明

- [x] Cyclops Action 支持 `target: prod`，读取 `.cyclops/prod/env.yaml` 的 `cluster`、`namespace` 和 `name`，并传入同目录的 `values.yaml`。检查目标名和路径，拒绝缺项或与显式目标参数混用。迁移期间继续支持现有显式调用和 `app + profile`。
- [x] CLI 支持 `cyclops deploy --name …`，本地显式传集群、命名空间、应用名、chart 版本和 `--values-file`。`apply` 暂作兼容入口，旧 `deploy --app … --profile …` 暂时保留。`.cyclops/` 由 Action 解析，API 继续按令牌范围与账号的命名空间权限授权。
- [x] 两个应用仓库把生产 values 移到 `.cyclops/prod/values.yaml`，新增 `.cyclops/prod/env.yaml`。目标分别为 `k8s-prod/pudong-next/pudong-next` 和 `k8s-prod/youyuan-next/youyuan-next`（集群、命名空间、应用名）。沿用现有资源名称及集群内 Secret 引用。
- [x] 两个 `Deploy production` workflow 保持 `workflow_dispatch`，从 `main` 手动选已发布的正式 chart 版本，使用 `production` 环境的 `CYCLOPS_TOKEN`，部署步骤传 `target: prod`。Release CI 继续负责发布镜像和 chart。
- [x] 验证 Action 解析结果与迁移前一致，CLI 和 CI 能定位同一个应用。两套生产配置已做 `create-only` 和 Helm dry-run。命名空间越权由自动化测试验证，生产未使用越权令牌发出测试请求。
- [x] 生产切换前记录 Helm revision、比对资源名称和持久卷设置、检查新声明引用的 Secret。从公网确认两套生产登录入口，并用客户端证书验证友缘生产只读查询。
- [x] 浦东生产从 revision 9 接管为 revision 10，chart 保持 `4.0.0`。见 [Cyclops 浦东应用](https://cyclops.adventurer.tech/apps/app_uztuqm)。[手动部署](https://github.com/36node-mekong/mekong-next/actions/runs/49064201772)成功。入口返回 HTTP 200，迁移 Job 成功，三个 TBox 副本均就绪并确认 MQTT 订阅，存量 PVC 绑定保持一致，切换后的状态快照任务成功。
- [x] 浦东验收通过后，友缘生产从 revision 19 接管为 revision 20，chart 从 `3.13.0` 切到 `3.13.1`。[手动部署](https://github.com/36node-mekong/youyuan-next/actions/runs/49064392844)成功。入口返回 HTTP 200，迁移 Job 成功，maint-admin 和 maint-worker 已就绪，`3.13.1` 的首轮排程任务成功。业务库和只读副本的存量 PVC 绑定保持一致，切换前后的生产只读查询均通过。见 [Cyclops 友缘应用](https://cyclops.adventurer.tech/apps/app_keqk2v)。

- [ ] 检查友缘生产只读副本下一次正常计划同步。切换后已确认同步 CronJob 的 UID、调度和最近一次成功记录保持一致。

### 迁移记录

- Cyclops Action 和 CLI 已发布为 [v0.11.0](https://github.com/36node/cyclops/releases/tag/v0.11.0)。生产声明和手动 workflow 分别合并到 [Mekong #179](https://github.com/36node-mekong/mekong-next/pull/179) 和 [友缘 #231](https://github.com/36node-mekong/youyuan-next/pull/231)。
- 崇明和 Mekong PR 声明见 [Mekong #180](https://github.com/36node-mekong/mekong-next/pull/180)。[崇明首次部署](https://github.com/36node-mekong/mekong-next/actions/runs/49060320556)成功，Mekong PR 开关仍关闭，启动前需创建 PR 命名空间并准备 `shared-secrets` 和数据初始化凭据。
- 友缘 UAT、PR 已迁移到各自命名空间。见 [友缘 #232](https://github.com/36node-mekong/youyuan-next/pull/232)、[UAT 部署](https://github.com/36node-mekong/youyuan-next/actions/runs/49058987240)和 [PR 清理](https://github.com/36node-mekong/youyuan-next/actions/runs/49058987284)。
- 数据库对外通道仍由 Cluster 管理。[Cluster #197](https://github.com/36node/cluster/pull/197) 记录了应用切换时保留的资源和前后复测步骤。

## 2. 收尾清理

两套生产已通过新 workflow 部署。移除兼容入口前，完成剩余内部调用方和历史功能的核对。

- [x] 核对 Cyclops、Mekong、友缘和 Cluster 主分支的 workflow 与脚本。Cyclops 和友缘的 stage 预览已验证，Mekong 的初始化与关闭清理已验证并开启常规预览。上线控制端近 72 小时没有旧格式的发布或部署记录，截至 2026-12-13 晚间（北京时间）。
- [x] E2E 2、3、4、6 已按名称部署，通过本机 OrbStack 验证。示例改用 `.cyclops/<目标>/env.yaml` 与 `values.yaml`。
- [x] 删除旧声明文件、Action 的旧参数以及 CLI 的 `release`、`deploy --app/--profile`、`apply` 和 Secret 的旧定位方式。
- [x] 删除没有已知调用方的旧 HTTP 入口，包括版本、部署列表与提交、目标列表与操作、变量、Secret 和应用令牌签发与吊销。保留部署状态和日志查询、后台操作及历史记录。
- [x] 生产已吊销最后一个旧应用令牌（Mekong）。移除旧应用令牌鉴权和后台管理入口，保留个人令牌和全局令牌的现有权限、两种日志查询及历史记录。

已验证的 stage 预览见 [Cyclops #67](https://github.com/36node/cyclops/pull/67)、[Mekong #181](https://github.com/36node-mekong/mekong-next/pull/181) 和 [友缘 #232](https://github.com/36node-mekong/youyuan-next/pull/232)。友缘旧 UAT 已在 Cyclops 清理，旧 CephFS PV 保留，新 UAT 的外部只读通道已复测。

- [ ] 更新文档、帮助和测试，复跑本地 CLI、CI 部署、PR 清理及命名空间权限验证。数据库旧字段与既有部署记录单独评估，确认读取和回滚路径后再决定数据迁移。
- [ ] 在本文补上迁移和清理 PR、验收记录及任何剩余项，完成后移入 `plans/archive/`。

历史设计见 [仓库声明部署](../adr/0002-declarative-deploy-with-agents.md) 和 [按名称部署](../adr/0006-ci-applies-apps-by-name.md)。
