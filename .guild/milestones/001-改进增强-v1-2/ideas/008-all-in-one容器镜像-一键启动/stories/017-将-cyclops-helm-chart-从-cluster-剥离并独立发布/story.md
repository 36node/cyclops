---
no: 17
type: "STORY"
title: "将 Cyclops Helm Chart 从 cluster 剥离并独立发布"
ownerId: "LKfhIpbHvTEm8oczF5SSq"
status: "OPEN"
level: 1
milestone: "改进增强 v1.2"
milestoneNo: 1
parentNo: 8
createdAt: "2026-07-06T07:30:22.744Z"
updatedAt: "2026-07-06T08:10:10.474Z"
---

# 将 Cyclops Helm Chart 从 cluster 剥离并独立发布

作为运维人员，我希望 Cyclops 的 Helm Chart 随 Cyclops monorepo 独立维护和发布，从而让应用代码、镜像版本和 Kubernetes 部署模板保持同步。

## 背景

当前 Cyclops 的部署配置位于 cluster 仓库中，cluster 同时承载 k3s 集群配置、共享服务配置和多个应用部署配置。随着 Cyclops 自身组件、环境变量、runner、AIO 和安装文档持续演进，部署模板与代码分离会增加版本错配和发布协调成本。

## 目标

将 Cyclops Helm Chart 从 cluster 仓库剥离到 Cyclops monorepo，作为 Cyclops 的独立部署产物发布和验证。

## 范围

- 在 Cyclops monorepo 中新增或迁移 Cyclops Helm Chart。
- Chart 不负责安装共享基础设施。
- 在 CI 中增加 chart lint/template/package 校验。
- 支持 Chart 独立版本号，并在 release 流程中发布为 OCI Chart 或可下载 artifact。
- 更新安装文档，说明 Cyclops Chart 的职责边界。

## 验收标准

- Cyclops monorepo 中存在可独立执行 `helm lint` 和 `helm template` 的 Chart。
- Chart 可以通过 values 部署、升级和卸载 Cyclops。
- Chart 版本可以独立于 cluster 仓库发布。
- Chart values 中不包含明文生产密钥，只引用 Secret 或外部配置。
- cluster 仓库不再维护 Cyclops 的 Helm Chart 主体配置。
