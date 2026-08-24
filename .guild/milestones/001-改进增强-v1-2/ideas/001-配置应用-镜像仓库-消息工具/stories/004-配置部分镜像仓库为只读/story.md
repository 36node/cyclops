---
no: 4
type: "STORY"
title: "配置部分镜像仓库为只读"
assigneeId: "tLK33FuRiic3wb2YtkFuR"
ownerId: "LKfhIpbHvTEm8oczF5SSq"
status: "CLOSED"
level: 0
milestone: "改进增强 v1.2"
milestoneNo: 1
parentNo: 1
createdAt: "2026-06-25T04:49:07.278Z"
updatedAt: "2026-07-19T03:28:58.454Z"
---

# 配置部分镜像仓库为只读

作为运维人员，我希望部分环境（如stage集群）的cyclops系统禁用推送/删除容器镜像，避免覆盖/删除生产环境共用的harbor仓库镜像。

### 验收标准

* 容器镜像仓库新增readonly: boolean字段。
* 镜像仓库管理页面，配置了只读权限的仓库禁止推送或删除镜像。
