---
no: 18
type: "STORY"
title: "将 Cyclops 部署 Playbook 从 cluster 剥离并独立管理"
ownerId: "LKfhIpbHvTEm8oczF5SSq"
status: "OPEN"
level: 1
milestone: "改进增强 v1.2"
milestoneNo: 1
parentNo: 8
createdAt: "2026-07-06T07:30:22.996Z"
updatedAt: "2026-07-06T08:10:15.873Z"
---

# 将 Cyclops 部署 Playbook 从 cluster 剥离并独立管理

作为运维人员，我希望 Cyclops 的 Ansible Playbook 随 Cyclops monorepo 独立维护，从而可以用 Cyclops 自己发布的部署产物把 Cyclops 部署到已有 k3s 集群。

## 背景

当前 cluster 仓库包含 k3s 集群、共享服务和多个应用的部署配置。Cyclops 作为一个独立平台应用，其部署流程应与自身 Helm Chart、镜像版本、环境变量和 release 流程保持一致，避免每次 Cyclops 变更都必须同步修改 cluster 仓库。

## 目标

将 Cyclops 部署 Playbook 从 cluster 仓库剥离到 Cyclops monorepo，并形成可独立构建、发布和执行的 Ansible runtime。

## 范围

- 在 Cyclops monorepo 中新增或迁移 Ansible Playbook 结构。
- 提供 `playbooks/sites/cyclops/deploy.yaml` 和 `playbooks/sites/cyclops/uninstall.yaml`。
- Playbook 通过 Helm Chart 部署 Cyclops，不直接管理共享基础设施。
- 支持 inventory 和 group vars 管理不同环境的 namespace、deploy、domain、image tag、Chart version 和依赖服务地址。
- 从 cluster 变量中剥离 Cyclops 专属配置，避免继续依赖 cluster 中的应用级 vars。
- 提供 Ansible runtime Dockerfile，并接入 monorepo 的镜像构建与发布流程。
- 明确 kubeconfig、Ansible Vault、Secret、外部依赖的注入方式。

## 验收标准

- Cyclops monorepo 中可以独立运行 Cyclops deploy/uninstall playbook。
- Playbook runtime 镜像可以独立构建和发布。
- Playbook 可以部署指定环境的 Cyclops，并支持卸载。
- cluster 仓库不再维护 Cyclops 的应用级 playbook 主体逻辑。
