# Release Workflow

本项目使用 Release Please 做版本管理和发布。为什么是下面这些产物、发在哪里，见 [ADR-0007](../adr/0007-release-artifacts.md)。

发布的产物都是公开的：镜像和 helm chart 发到 Docker Hub 的 `36node` 组织，CLI 发到 npm。整个 Release workflow 跑在 GitHub 托管的 `ubuntu-latest` 上，用到 3 个仓库 secret：

| secret | 用途 |
| --- | --- |
| `DOCKERHUB_USERNAME`、`DOCKERHUB_TOKEN` | 推镜像和 chart 到 Docker Hub 的 `36node` 组织（需要 Read & Write 权限） |
| `NPM_TOKEN` | 发布 npm 包 `@36node/cyclops-cli` |

PR 和预发的镜像、chart 不经过这里，由 CI 推到内部 Harbor，见 [CI](./ci.md)。

## 工作原理

```text
push conventional commits 到 main
              ↓
   Release Please 创建/更新 Release PR
              ↓
        合并 Release PR
              ↓
   ├─ 创建 Git Tag (v0.3.0)
   ├─ 创建 GitHub Release
   ├─ 更新 CHANGELOG
   ├─ 构建并推送三个组件的镜像（Docker Hub）
   ├─ 推送 helm chart（两个 chart，Docker Hub）
   └─ 发布 CLI 的 npm 包（每次统一发版）
```

## 版本管理

从 **0.3.0** 起采用统一版本号，见 [ADR-0009](../adr/0009-unified-release-version.md)。根 package.json、四个正式应用、两个 chart 同时升版；每次发布全部正式产物。内部 private 包和样例应用不参与版本对齐。

| 产物 | 统一版本示例 |
| --- | --- |
| Git tag / GitHub Release | `v0.3.0` |
| admin / agent / gateway 镜像 | `36node/cyclops-<组件>:0.3.0`，另更新 `latest` |
| 控制端 / agent chart | `oci://registry-1.docker.io/36node/cyclops-chart:0.3.0` / `cyclops-agent-chart:0.3.0` |
| CLI | `@36node/cyclops-cli@0.3.0` |

Release Please 只跟踪根路径 `.`，标题如 `chore(main): release 0.3.0`，更新根 `CHANGELOG.md`。`extra-files` 同步四个应用 package.json 和两个 chart 的 version/appVersion；发布 workflow 用统一 tag 检出代码，以统一版本打包所有产物，并写入 gateway image tag。

应用内历史 CHANGELOG 保留；新版本不再生成组件独立 tag。admin-v2.x Git 标签和 Docker Hub 对应旧镜像标签，须在 UAT、prod 均更新成功后清理，门槛见 ADR-0009。

CLI 用 `pnpm publish` 发布（会把 `workspace:*` 换成真实版本），带 npm provenance。重跑 workflow 时，这个版本已经发过就跳过。

## Commit 规范

使用 Conventional Commits：

```text
<type>(<scope>): <description>
```

`feat`、`fix`、`perf` 触发统一发版；`docs`、`chore`、`refactor` 等不会。scope 只说明改动范围，不控制组件是否发版。`services/`、`packages/db/` 等公共代码也参与版本计算，无需额外改动 admin 文件。

首次迁移用提交 footer `Release-As: 0.3.0` 强制版本，后续不固定 release-as。manifest 在迁移 PR 中为空，机器人生成首次发版 PR 时写入 `".": "0.3.0"`，不伪造历史统一版本。不要把迁移 PR 当作正式发版 PR；应先合入配置，再检查机器人生成的新发版内容。

## 配置文件

| 文件 | 说明 |
| --- | --- |
| `release-please-config.json` | Release Please 配置（根版本、额外文件、CHANGELOG 分节） |
| `.release-please-manifest.json` | 统一版本基线（键为 `.`） |
| `.github/workflows/release.yml` | Release workflow |
| `docker-bake.hcl` | 镜像的构建配置，和 CI 共用 |
