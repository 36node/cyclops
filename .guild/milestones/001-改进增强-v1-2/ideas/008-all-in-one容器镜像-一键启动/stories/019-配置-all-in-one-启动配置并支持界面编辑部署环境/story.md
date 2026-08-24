---
no: 19
type: "STORY"
title: "配置 All-in-One 启动配置并支持界面编辑部署环境"
ownerId: "LKfhIpbHvTEm8oczF5SSq"
status: "OPEN"
level: 0
milestone: "改进增强 v1.2"
milestoneNo: 1
parentNo: 8
createdAt: "2026-07-06T07:30:23.246Z"
updatedAt: "2026-07-06T08:10:41.218Z"
---

# 配置 All-in-One 启动配置并支持界面编辑部署环境

作为运维人员，我希望 All-in-One 启动后能自动加载默认配置，并在界面中编辑应用 id、namespace、deploy 等部署参数，从而快速把 Cyclops 或目标应用部署到对应环境。

## 背景

Cyclops 已有 AIO 镜像方向，用于简化本地运行和一键启动。为了让 AIO 更接近可交付部署工具，需要在启动阶段加载默认配置，并提供界面化配置入口，让用户不用手写完整配置文件也能选择目标环境和部署参数。

## 目标

完善 AIO 启动配置加载能力，并在界面中提供部署参数选择入口，支持按 id、namespace、deploy 等配置部署到对应环境。

## 范围

* AIO 启动时自动加载默认配置文件。
* 支持通过环境变量或挂载配置覆盖默认配置。
* 默认配置中包含可选应用列表、环境列表、namespace、deploy、镜像 tag、playbook/chart 版本等基础字段。
* 界面提供配置选择入口，用户可以选择或填写应用 id、namespace、deploy 等部署参数。
* 用户确认后，将选择结果写入 Cyclops 应用配置或触发对应部署流程。
* 对缺失的 kubeconfig、Harbor、Postgres、Redis、playbook/chart 配置给出明确提示。
* 保持 AIO 本地快速启动体验，不要求用户先理解完整 Ansible/Helm 细节。

## 验收标准

* AIO 启动时可以加载默认配置并进入可用状态。
* 用户可以在界面中修改 id、namespace、deploy 等部署参数。
* 用户提交配置后，Cyclops 可以使用这些参数生成或更新应用部署配置。
* 配置缺失或不可用时，界面有明确错误提示。
* 环境变量和挂载配置可以覆盖默认配置。
* 文档说明 AIO 默认配置、覆盖方式和界面配置流程。
