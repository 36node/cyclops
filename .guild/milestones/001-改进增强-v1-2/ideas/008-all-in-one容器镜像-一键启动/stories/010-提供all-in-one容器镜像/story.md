---
no: 10
type: "STORY"
title: "提供all in one容器镜像"
assigneeId: "tLK33FuRiic3wb2YtkFuR"
ownerId: "LKfhIpbHvTEm8oczF5SSq"
status: "CLOSED"
level: 2
milestone: "改进增强 v1.2"
milestoneNo: 1
parentNo: 8
createdAt: "2026-06-25T08:36:43.624Z"
updatedAt: "2026-07-19T03:28:58.498Z"
---

# 提供all in one容器镜像

新增apps/aio，打包出all in one容器镜像。

### 功能

支持监控、资源、应用相关功能。

此次不包含工具相关功能。

### Supervisor

镜像中包含postgres, redis, admin, runner。

使用supervisor（e.g. runit）管理容器内多进程。

### 配置

支持yaml配置文件，配置文件优先级低于env环境变量。

配置文件结构参考 [https://qibuqibu.feishu.cn/wiki/BWuawtbyHiUgXokY21XcYLF5nT2?fromScene\=spaceOverview](https://qibuqibu.feishu.cn/wiki/BWuawtbyHiUgXokY21XcYLF5nT2?fromScene=spaceOverview)
