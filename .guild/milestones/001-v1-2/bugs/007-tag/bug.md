---
no: 7
type: "BUG"
title: "无法导入无tag的镜像"
status: "OPEN"
level: 1
milestone: "改进增强 v1.2"
milestoneNo: 1
createdAt: "2026-06-25T05:30:09.361Z"
updatedAt: "2026-06-26T11:40:55.222Z"
---

# 无法导入无tag的镜像

通过tag导出的镜像（`docker save -o redis.tar docker.io/library/redis:7-alpine`），可以正常导入系统。

通过id导出的镜像（`docker save -o redis-hash.tar 49898aa0365c`），无法正常导入系统。

期望支持通过id导出的镜像。
