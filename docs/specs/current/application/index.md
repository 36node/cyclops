# 当前产品需求

> **已下线（2026-11）**：本文描述的是旧的部署链路（runner + Ansible playbook + webhook），相关代码已删除，仅作历史参考。现在的做法见 [应用部署](../../../architecture/deploy/overview.md)。

本目录定义当前产品行为与验收标准；如与[变更记录](../../)冲突，以本目录为准。

## 覆盖范围

本批 PRD 描述以下能力的当前产品行为：

- **应用配置**：设置 → 应用设置（Admin UI）与 CI Runner API（`GET/PUT/DELETE /api/settings/applications`）
- **部署/卸载**：应用详情页（Admin UI）与 Webhook API（`POST /api/hooks/:token/deploy|uninstall`）

实现细节、API 契约与 Runner 执行流程见工程文档（`architecture/application/deploy.md`，已于 2026-12-05 删除，需要时看 git 历史）。PRD 与 engineering 文档分工：前者定义产品行为与验收标准，后者定义实现与接口细节。

## 阅读顺序

1. [产品与领域模型](./product-domain-model/)：通用语言、参与者、核心概念、关系、所有权边界及领域边界。
2. [关键场景与验收](./acceptance-scenarios/)：跨入口、用户或调用方可见的当前验收场景。

## 历史参考

[变更记录](../../) 保留历史功能设计与验收意图，供追溯使用。