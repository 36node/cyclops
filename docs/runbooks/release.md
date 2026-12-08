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
   ├─ 创建 Git Tag (admin-v1.0.0 / agent-v1.0.0 …)
   ├─ 创建 GitHub Release
   ├─ 更新 CHANGELOG
   ├─ 构建并推送这次发了版的组件的镜像（Docker Hub）
   ├─ 推送 helm chart（agent 或 admin 发版时，Docker Hub）
   └─ 发布 CLI 的 npm 包（cli 发版时）
```

## 版本管理

各组件的版本号各自独立。一次合并可能只发其中几个，没发版的组件不会重新构建。

| 组件 | 目录 | Tag 格式 | 产物 |
| --- | --- | --- | --- |
| admin | `apps/admin` | `admin-v1.0.0` | 镜像 `36node/cyclops-admin:1.0.0`（带同步数据库 schema 的 prisma）；控制端 chart |
| agent | `apps/agent` | `agent-v1.0.0` | 镜像 `36node/cyclops-agent:1.0.0`；agent chart |
| gateway | `apps/gateway` | `gateway-v1.0.0` | 镜像 `36node/cyclops-gateway:1.0.0` |
| cli | `apps/cli` | `cli-v1.0.0` | npm 包 `@36node/cyclops-cli@1.0.0` |

每个镜像同时推 `<version>` 和 `latest` 两个标签。

helm chart 跟着组件发版，推到 `oci://registry-1.docker.io/36node`：

| chart | 目录 | 什么时候推 | 版本 |
| --- | --- | --- | --- |
| `cyclops-chart`（控制端） | `infra/helm/cyclops` | admin 发版时 | admin 的版本 |
| `cyclops-agent-chart` | `apps/agent/chart` | agent 发版时 | agent 的版本 |

控制端 chart 的版本跟 admin 走，web 和执行 `prisma db push` 的 initContainer 都用 admin 镜像。gateway 是独立发版的：打包控制端 chart 时，workflow 把 `.release-please-manifest.json` 里 gateway 当时的版本写进 `gateway.image.tag`。

CLI 用 `pnpm publish` 发布（会把 `workspace:*` 换成真实版本），带 npm provenance。重跑 workflow 时，这个版本已经发过就跳过。

## Commit 规范

使用 Conventional Commits：

```text
<type>(<scope>): <description>
```

`feat`、`fix` 会触发发版；`docs`、`chore`、`refactor` 等不会。哪个组件发版由改动的文件所在的目录决定，不看 scope。scope 只是给人看的，常用的：

- `admin`：管理后台
- `db`：Prisma schema（随 admin 发版，见下）
- `agent`、`gateway`、`cli`：对应的组件
- 不写 scope：公共包或根目录的变更

`packages/db` 和 `services/` 都不是组件，只改它们的提交不会触发发版。schema 变更要随 admin 发版：同一个 PR 里要有一个改到 `apps/admin` 下文件的 `feat` / `fix` 提交（一般是调用方的改动）。

## 配置文件

| 文件 | 说明 |
| --- | --- |
| `release-please-config.json` | Release Please 配置（组件清单、CHANGELOG 分节） |
| `.release-please-manifest.json` | 各组件当前的版本 |
| `.github/workflows/release.yml` | Release workflow |
| `docker-bake.hcl` | 镜像的构建配置，和 CI 共用 |
