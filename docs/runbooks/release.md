# Release Workflow

本项目使用 Release Please 做版本管理和发布。

Release Please 跑在 `ubuntu-latest`，镜像构建跑在 `arc-runners-36node`，产物推到 `harbor.36node.com/cyclops`，用 `HARBOR_USERNAME` / `HARBOR_PASSWORD` 登录（需要推送权限）。runner 的情况见 [CI 的运行环境](ci.md#运行环境)。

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
   ├─ 构建并推送这次发了版的组件的镜像
   └─ 推送 helm chart（agent 或 admin 发版时）
```

## 版本管理

各组件的版本号各自独立。一次合并可能只发其中几个，没发版的组件不会重新构建。

| 组件 | 目录 | Tag 格式 | 镜像 |
| --- | --- | --- | --- |
| admin | `apps/admin` | `admin-v1.0.0` | `harbor.36node.com/cyclops/admin:1.0.0` |
| db | `packages/db` | `db-v1.0.0` | `harbor.36node.com/cyclops/db:1.0.0` |
| agent | `apps/agent` | `agent-v1.0.0` | `harbor.36node.com/cyclops/agent:1.0.0` |
| gateway | `apps/gateway` | `gateway-v1.0.0` | `harbor.36node.com/cyclops/gateway:1.0.0` |
| cli | `apps/cli` | `cli-v1.0.0` | `harbor.36node.com/cyclops/cli:1.0.0` |
| aio | `apps/aio` | `aio-v1.0.0` | `harbor.36node.com/cyclops/aio:1.0.0` |

每个镜像同时推 `<version>` 和 `latest` 两个标签。

helm chart 跟着组件发版，推到 `oci://harbor.36node.com/cyclops/charts`：

| chart | 目录 | 什么时候推 | 版本 |
| --- | --- | --- | --- |
| `cyclops`（控制端） | `infra/helm/cyclops` | admin 发版时 | admin 的版本 |
| `cyclops-agent` | `apps/agent/chart` | agent 发版时 | agent 的版本 |

控制端的 chart 版本只跟 admin 走。db 和 gateway 的版本号和它不一样，安装时要显式填 `db.image.tag`、`gateway.image.tag`（见[控制端手册](./control-plane.md)）。

## Commit 规范

使用 Conventional Commits：

```text
<type>(<scope>): <description>
```

`feat`、`fix` 会触发发版；`docs`、`chore`、`refactor` 等不会。哪个组件发版由改动的文件所在的目录决定，不看 scope。scope 只是给人看的，常用的：

- `admin`：管理后台
- `db`：Prisma schema 和数据库工具镜像
- `agent`、`gateway`、`cli`、`aio`：对应的组件
- 不写 scope：公共包或根目录的变更

## 配置文件

| 文件 | 说明 |
| --- | --- |
| `release-please-config.json` | Release Please 配置（组件清单、CHANGELOG 分节） |
| `.release-please-manifest.json` | 各组件当前的版本 |
| `.github/workflows/release.yml` | Release workflow |
| `docker-bake.hcl` | 镜像的构建配置，和 CI 共用 |
