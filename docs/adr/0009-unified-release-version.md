# ADR-0009：Cyclops 统一版本号

- 状态：已采纳（2026-12-08）
- 调整：[ADR-0007](./0007-release-artifacts.md) 中组件独立发版的规则；产物名称和发布位置不变。

## 决策

从 0.3.0 起，Cyclops 使用一个版本号：根 package.json、admin、agent、gateway、CLI、两个 Helm chart 一起升版。每次正式发布均发布三个镜像、两个 chart 和 CLI；组件仍可独立部署、扩缩容。

Release Please 只跟踪根路径 `.`，统一 tag 为 `vX.Y.Z`、统一根 CHANGELOG，PR 标题包含版本。`extra-files` 自动同步四个应用 package.json 和两个 chart 的 version/appVersion。内部 private 包和样例应用不属于正式产物，不要求同步版本。

根路径覆盖 apps、services、packages 和部署工具；任何路径的 feat/fix/perf 都参与版本计算，不再要求公共包变更顺带修改 admin。chore/docs/refactor 不触发常规升版。

## 迁移

- admin 的 2.x 和根 package.json 的 5.x 属于历史版本线，保留历史标签和分组件 CHANGELOG，不删除、不重写已发布产物。
- 以旧 admin-v2.0.1 的提交作为首次统一日志的起点（bootstrap-sha）。manifest 的 `.` 初始基线是 0.2.0，用于计算下一次发布；并不表示过去发布过统一 v0.2.0。
- 迁移提交使用一次性的 `Release-As: 0.3.0` footer，确保首版为 0.3.0；不设置永久 release-as，后续按 Conventional Commits 正常升版。
- 迁移 PR 本身不创建发布标签、不推正式产物；合入后由机器人重新生成待发版 PR，再合并该发版 PR 才正式发布。
- 使用统一版本安装时显式选择 0.3.0。历史 2.x/5.x 不按 SemVer 自动降级为 0.3.0。

## 发布约束

workflow 从统一 release 输出读取 tag/version，所有构建检出该 tag，避免 main 后续提交混入发布。控制端 chart 的 gateway image tag 也绑定统一版本。历史组件 tag 的命名不再用于判断新版本。
