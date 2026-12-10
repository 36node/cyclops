# 部署简化

依据 [ADR-0014](../../adr/0014-app-secrets-registry-credentials-and-deletion.md)。

## 验收

- UI 和 CI 删除同一应用均执行 agent 清理；离线、旧 agent、归属冲突和清理失败时保留记录，可重试。UI 输入应用名确认。
- PVC 使用应用身份和资源 UID 追踪，覆盖 chart PVC 和 StatefulSet 卷；不误删同名前缀、外部挂载、重建资源。卸载、升级和 agent 重启后归属可恢复。
- 账号凭证加密落库，列表不返回密码；更新、删除、命名空间转让会全量同步，离线待同步，迟到版本不覆盖新版本。
- 命名空间归属与访问账号独立。默认 ServiceAccount 引用账号凭证，保留其他引用；chart 自管凭证不受覆盖。
- 应用 Secrets 独立；取消共享 Secrets 和模式写入口，迁移既有账号权限及令牌范围，不扩大权限。
- Action 的 delete-namespace 保留但忽略并提示废弃。
- 全部格式、类型、依赖、文档和测试检查通过，完成可用的本地验收。
