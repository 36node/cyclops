# Release Workflow

本项目使用 Release Please 做版本管理和发布。为什么是下面这些产物、发在哪里，见 [ADR-0007](../adr/0007-release-artifacts.md)。

发布的产物都是公开的：镜像和 helm chart 发到 Docker Hub 的 `36node` 组织，CLI 发到 npm。整个 Release workflow 跑在 GitHub 托管的 `ubuntu-latest` 上，用到 2 个仓库 secret：

| secret | 用途 |
| --- | --- |
| `DOCKERHUB_USERNAME`、`DOCKERHUB_TOKEN` | 推镜像和 chart 到 Docker Hub 的 `36node` 组织（需要 Read & Write 权限） |

CLI 不用 token：npm 上 `@36node/cyclops-cli` 的 Settings → Trusted Publisher 配了 GitHub Actions（`36node/cyclops`、`release.yml`，允许 `npm publish` 和 `npm dist-tag`），发布时 npm 用 OIDC 认证。trusted publishing 只支持 GitHub 托管的 runner；workflow 文件改名后要在 npm 上重新配。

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
   ├─ 推送 helm chart（cyclops-chart，Docker Hub）
   ├─ 发布 CLI 的 npm 包（每次统一发版）
   └─ 把 Action 的主版本标签（v0）移到这个版本
```

## 版本管理

从 **0.3.0** 起采用统一版本号，见 [ADR-0009](../adr/0009-unified-release-version.md)。根 package.json、四个正式应用、chart 同时升版；每次发布全部正式产物。内部 private 包和样例应用不参与版本对齐。

| 产物 | 统一版本示例 |
| --- | --- |
| Git tag / GitHub Release | `v0.3.0` |
| admin / agent / gateway 镜像 | `36node/cyclops-<组件>:0.3.0`，另更新 `latest` |
| chart（控制端和 agent，[ADR-0012](../adr/0012-one-chart-with-switches.md)） | `oci://registry-1.docker.io/36node/cyclops-chart:0.3.0`；`cyclops-agent-chart` 停在 0.4.0 |
| CLI | `@36node/cyclops-cli@0.3.0` |
| GitHub Action（根目录 `action.yml`） | `36node/cyclops@v0.3.0`；主版本标签 `v0` 跟随最新发布 |

Release Please 只跟踪根路径 `.`，标题如 `chore(main): release 0.3.0`，分支为 `release-please--branches--main--components--cyclops`，更新根 `CHANGELOG.md`。`extra-files` 同步四个应用 package.json 和 chart 的 version/appVersion；发布 workflow 用统一 tag 检出代码，以统一版本打包所有产物，并写入 gateway image tag。

应用内历史 CHANGELOG 保留；新版本不再生成组件独立 tag。admin-v2.x Git 标签和 Docker Hub 对应旧镜像标签，须在 UAT、prod 均更新成功后清理，门槛见 ADR-0009。

CLI 用 `pnpm publish` 发布（会把 `workspace:*` 换成真实版本，实际由 npm 上传），经 trusted publishing 认证，自动带 provenance。重跑 workflow 时，这个版本已经发过就跳过。

镜像、chart、CLI 都发完后，workflow 把主版本标签（`v0`、以后的 `v1`）强制移到这次的 tag 上，应用仓库用 `uses: 36node/cyclops@v0` 就能跟上最新版本；要固定版本时写完整 tag（`@v0.3.0`）。主版本标签只是 Git 标签，没有对应的 GitHub Release。

### 发版 PR 必须带组件名

配置里不要写 `"separate-pull-requests": false`。只有一个包时，它会让发版 PR 走合并插件，分支名变成不带组件的 `release-please--branches--main`；合并后 Release Please 拿分支里的组件（空）和配置的 `package-name`（`cyclops`）比对，对不上就不建 Release、不打 tag，日志里只有一行 `PR component: undefined does not match configured component: cyclops`，workflow 仍显示成功。0.3.0 就是这样没发出去的，后来手动补发。

## 手动补发

某个版本的发版 PR 已经合并，但 tag 或产物没发出去（或者要重发）时用。Release workflow 的手动触发（`workflow_dispatch`）有一个 `tag` 输入：填了就跳过 Release Please，校验这个 tag 后直接发布它的镜像、chart 和 CLI；留空时照常运行 Release Please。

1. 先建 tag 和 GitHub Release：tag 指向发版 PR 的合并提交，名为 `vX.Y.Z`，正文用发版 PR 里的 changelog。workflow 要求 tag 已经存在，且该 tag 下根 `package.json` 的版本与之一致。
2. 再把发版 PR 的标签从 `autorelease: pending` 改成 `autorelease: tagged`。顺序不能反：还有已合并、带 pending 的发版 PR 时，Release Please 会中止（`There are untagged, merged release PRs outstanding`）；而先摘掉 pending、tag 又还不存在时，下一次推送 main 可能再提一次同一个版本。
3. 在 main 上手动触发 Release workflow，`tag` 填 `vX.Y.Z`。workflow 定义取自 main，构建用的代码、`docker-bake.hcl` 和 chart 取自 tag。

只有补发的版本等于 main 上 manifest 的当前版本时，才更新镜像的 `latest`、npm 的 `latest` 和 Action 的主版本标签；补发旧版本时镜像只推版本号标签，npm 用 dist-tag `republished`。已经发过的 npm 版本会跳过，镜像和 chart 会按 tag 的代码重新推送同一个版本号。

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
| `.github/workflows/release.yml` | Release workflow（含手动补发入口） |
| `docker-bake.hcl` | 镜像的构建配置，和 CI 共用 |
