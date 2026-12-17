# ADR-0014 实施计划

依据 [ADR-0014](../adr/0014-app-secrets-registry-credentials-and-deletion.md) 和[规格](../specs/202612-01-deploy-simplification/spec.md)。

- [x] 完整删除协议、资源 UID 归属追踪与 agent 测试。
- [x] 统一 services 删除流程、持久化进度、并发保护与确认界面。
- [x] 账号凭证加密存储、命名空间归属、保留数据的 SQL 迁移。
- [x] 凭证全量同步、版本保护、离线恢复与部署前检查。
- [x] 凭证与归属管理界面，应用 Secrets 独立入口。
- [x] 移除模式及共享写入路径，兼容旧 Action 输入，迁移权限与配置。
- [x] 更新当前规格与运维文档，运行 just check 和本地浏览器验收。

只修改 Cyclops；youyuan-next 的配套工作按 ADR 记录，跨仓库变更另行跟踪。

## 验证记录（2026-12-10）

- `just check`：格式、类型、依赖方向、文档链接及 379 项测试通过。
- `helm lint infra/helm/cyclops` 和 Action shell 语法检查通过。
- 独立 PostgreSQL：全部 migrations 从空库应用；另一个测试库回放旧模式/账号/令牌数据，验证权限、归属歧义处理、迁移门槛及精确范围转换。
- 浏览器：账号凭证保存成功、密码输入清空、数据库无明文；应用名错误时删除禁用、匹配后启用；命名空间归属与访问名单正确显示，变更归属后自动同步凭证。
- 实际 kubectl 对本地测试 API 验证 UID DeleteOptions 请求体，以及资源已消失时 `wait --for=delete` 成功。
- [ ] 真实 Kubernetes 端到端验收：本机 OrbStack API `127.0.0.1:26443` 拒绝连接，未改动线上集群。发布前需验证真实 StatefulSet/PVC 生命周期、存储 finalizer 和默认 ServiceAccount 拉取。

代码与文档完成不代表线上迁移已执行；旧共享配置迁移、密钥备份和真实集群验收仍是发布条件。
