# 应用部署日志

应用部署日志用于在 admin 应用详情页查看最近一次部署任务的实时输出和终态回放。

## 数据流

1. runner 执行 BullMQ job，并通过 `job.log()` 写入实时日志。
2. job 进入 `SUCCEEDED` / `ERROR` 终态前，runner 从 BullMQ 分页读取全量日志并写入 `TaskLog.logs`。
3. admin 通过 `/api/applications/{appId}/tasks/{taskId}/logs` 建立 SSE：
   - 任务运行中：从 BullMQ 按 offset 增量读取。
   - 任务已结束：优先从 `TaskLog.logs` 回放剩余日志，BullMQ 仅作为兜底。

## SSE 协议

- `event: status`：payload 为 `{ "status": "PENDING" | "RUNNING" | "SUCCEEDED" | "ERROR" }`。
- `event: log`：payload 为单行日志文本。
- `event: done`：payload 同 `status`，表示流结束。
- `event: error`：payload 为 `{ "code": string, "status": number }`。
- comment `: keepalive`：无日志输出时保持连接。

错误传递分工：

- 未登录请求返回 HTTP 401 JSON，不建立 SSE stream。
- task 不存在、跨 appId、卸载任务等业务错误，在 SSE stream 内返回 `event: error`。
- 前端根据 EventSource `readyState` 区分 HTTP 失败和网络抖动：`CLOSED` 标错，`CONNECTING` 保持自动重连。

## URL 自动打开

设置页「保存并部署」或「重置并部署」提交成功后跳转：

```text
/applications/{appId}?open-deploy-logs=1&task-id={taskId}
```

应用详情页消费该 query 后自动打开部署日志弹窗，并通过 `router.replace` 清理 query，避免刷新后重复弹出。

## 边界

- 「部署日志」只展示 deploy / redeploy 任务，不展示 uninstall 任务。
- 本期只展示最近一次部署任务，不提供部署历史列表。
- runner 会持久化 `CONTAINER_IMAGE_PUSH` 的日志，但 admin 暂未提供镜像推送日志入口。
