# 生产部署声明迁移与收尾清单

状态：方案已确认，待实施。先迁浦东和友缘，完成生产验收后再单独清理旧格式。Cyclops 尚未对外正式发布，已确认迁完的内部调用无需长期保留兼容层。

## 1. 迁移生产部署声明

- [ ] Cyclops Action 支持 `target: prod`，读取 `.cyclops/prod/env.yaml` 的 `cluster`、`namespace` 和 `name`，并传入同目录的 `values.yaml`。检查目标名和路径，拒绝缺项或与显式目标参数混用。迁移期间继续支持现有显式调用和 `app + profile`。
- [ ] CLI 支持 `cyclops deploy --name …`，本地显式传集群、命名空间、应用名、chart 版本和 `--values-file`。`apply` 暂作兼容入口，旧 `deploy --app … --profile …` 暂时保留。`.cyclops/` 由 Action 解析，API 继续按令牌范围与账号的命名空间权限授权。
- [ ] 两个应用仓库把生产 values 移到 `.cyclops/prod/values.yaml`，新增 `.cyclops/prod/env.yaml`。目标分别为 `k8s-prod/pudong-next/pudong-next` 和 `k8s-prod/youyuan-next/youyuan-next`（集群、命名空间、应用名）。沿用现有资源名称及集群内 Secret 引用。
- [ ] 两个 `Deploy production` workflow 保持 `workflow_dispatch`，从 `main` 手动选已发布的正式 chart 版本，使用 `production` 环境的 `CYCLOPS_TOKEN`，部署步骤传 `target: prod`。Release CI 继续负责发布镜像和 chart。
- [ ] 验证 Action 解析结果与迁移前一致，CLI 和 CI 能定位同一个应用，越权命名空间仍返回 `403`。两套生产配置分别做 `create-only`、Helm dry-run，核对 Ingress、PVC、Secret 引用和迁移 hook。
- [ ] 安排生产窗口。先接管友缘的既有 Helm release 并用新 workflow 手动部署，验收入口、持久卷、worker 和定时任务。通过后再接管浦东，验收入口、TBox 消费和定时任务。记录两套 GitHub run、Cyclops 部署记录及切换前的 Helm revision。

## 2. 收尾清理

开始条件：两套生产均已通过新 workflow 部署并验收，且已核对其余内部调用方和仍需保留的历史功能。

- [ ] 盘点旧格式和旧命令的调用方，至少检查 Cyclops 自己的 PR 预览与关闭清理、应用仓库的 CI、示例和 E2E 脚本。结合控制端的部署记录核对近期实际调用，把每项标为已迁移或可移除。
- [ ] 迁移仍在使用的调用方，尤其要同时迁移 PR 的创建和关闭清理。处理旧链路创建且仍存活的预览 release，验证新链路能清理；已不需要的预览按现有运维流程清理。
- [ ] 移除旧声明格式和相应的 Action 参数、解析及发布分支，检查 `cyclops.yaml`、`envs/<profile>.yaml`、`app/profile/publish/alias`。统一示例为 `.cyclops/<目标>/env.yaml` 与 `values.yaml`。
- [ ] 移除仅服务旧格式的 CLI 分支及其 API 和应用令牌入口。逐项核对版本查询、历史记录、回滚和 Secret 管理的调用方后再删共用代码。等内部调用方改用 `deploy --name` 后，一并清理只为迁移保留的 `apply` CLI 别名。
- [ ] 更新文档、帮助和测试，复跑本地 CLI、CI 部署、PR 清理及命名空间权限验证。数据库旧字段与既有部署记录单独评估，确认读取和回滚路径后再决定数据迁移。
- [ ] 在本文补上迁移和清理 PR、验收记录及任何剩余项，完成后移入 `plans/archive/`。

历史设计见 [仓库声明部署](../adr/0002-declarative-deploy-with-agents.md) 和 [按名称部署](../adr/0006-ci-applies-apps-by-name.md)。
