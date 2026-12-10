# ADR-0009：Cyclops 统一版本号

- 状态：已采纳（2026-12-08）
- 调整：[ADR-0007](./0007-release-artifacts.md) 中组件独立发版的规则；产物名称和发布位置不变。

## 决策

从 0.3.0 起，Cyclops 使用一个版本号：根 package.json、admin、agent、gateway、CLI、Helm chart 一起升版。每次正式发布均发布三个镜像、chart 和 CLI（0.4.0 及以前是两个 chart，见 [ADR-0012](./0012-one-chart-with-switches.md)）；组件仍可独立部署、扩缩容。

Release Please 只跟踪根路径 `.`，统一 tag 为 `vX.Y.Z`、统一根 CHANGELOG，PR 标题包含版本。`extra-files` 自动同步四个应用 package.json 和 chart 的 version/appVersion。内部 private 包和样例应用不属于正式产物，不要求同步版本。

根路径覆盖 apps、services、packages 和部署工具；任何路径的 feat/fix/perf 都参与版本计算，不再要求公共包变更顺带修改 admin。chore/docs/refactor 不触发常规升版。

## 迁移

- admin 的 2.x 和根 package.json 的 5.x 属于历史版本线，保留分组件 CHANGELOG，不重写历史产物；旧 admin-v2.x 标签按下面的升级门槛清理。
- 以旧 admin-v2.0.1 的提交作为首次统一日志的起点（bootstrap-sha）。迁移时 manifest 为空，因为尚未发布过统一版本；首次发版 PR 会写入 `".": "0.3.0"`。
- 迁移提交使用一次性的 `Release-As: 0.3.0` footer，确保首版为 0.3.0；不设置永久 release-as，后续按 Conventional Commits 正常升版。
- 迁移 PR 本身不创建发布标签、不推正式产物；合入后由机器人重新生成待发版 PR，再合并该发版 PR 才正式发布。
- 使用统一版本安装时显式选择 0.3.0。历史 2.x/5.x 不按 SemVer 自动降级为 0.3.0。

## 发布约束

workflow 从统一 release 输出读取 tag/version，所有构建检出该 tag，避免 main 后续提交混入发布。控制端 chart 的 gateway image tag 也绑定统一版本。历史组件 tag 的命名不再用于判断新版本。

## 旧版本清理门槛

确认预发集群上的 UAT 控制端和生产集群上的控制端均已更新到统一版本，工作负载 rollout 完成、实际镜像已切换后，才删除 GitHub 的 admin-v2.x Git 标签和 Docker Hub 的 cyclops-admin:2.x 镜像标签。核对 image digest，避免删除新版本或 latest；不删除共享 manifest digest。当前已知 Git 标签为 admin-v2.0.0、admin-v2.0.1，执行前重新枚举。

这个清理授权不包含生产部署、Harbor 镜像、其他组件标签或 GitHub Release。Docker Hub 标签须经有权限的账号列出后确定；公开 API 的 404 不能当作已清理。
