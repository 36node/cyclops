---
name: release
description: Cyclops 的发版与镜像：release-please 组件、Conventional Commits 怎么写才会（或不会）触发发版、镜像 tag 和指纹，以及如何在合并前验证。
---

# 发版

详细流程见 `docs/runbooks/release.md` 和 `docs/runbooks/ci.md`。

## 组件

release-please 按路径识别组件，配置在 `release-please-config.json`，当前版本在 `.release-please-manifest.json`：

| 路径 | 组件 / tag | 镜像 |
| --- | --- | --- |
| `apps/admin` | `admin-vX.Y.Z` | `cyclops/admin`；同时把 `infra/helm/cyclops` 推到 `cyclops/charts/cyclops` |
| `apps/runner` | `runner-vX.Y.Z` | `cyclops/runner` |
| `apps/aio` | `aio-vX.Y.Z` | `cyclops/aio` |
| `apps/mqtt-subscriber` | `mqtt-subscriber-vX.Y.Z` | `cyclops/mqtt-subscriber` |
| `apps/mqtt-producer` | `mqtt-producer-vX.Y.Z` | `cyclops/mqtt-producer` |
| `packages/db` | `db-vX.Y.Z` | `cyclops/db` |
| `apps/agent` | `agent-vX.Y.Z` | `cyclops/agent`；同时把 `apps/agent/chart` 推到 `cyclops/charts/cyclops-agent` |
| `apps/cli` | `cli-vX.Y.Z` | `cyclops/cli` |

`services/` 和其他 `packages/` 不是组件，改它们只会通过依赖它们的 app 体现。

## 提交信息

- `feat` / `fix` / `perf` 会让改动路径所在的组件发版；`refactor` / `chore` / `docs` / `ci` / `test` 不会。
- 纯结构调整、搬目录用 `refactor` 或 `chore`，避免误发版。
- scope 写组件名：`feat(admin): ...`、`fix(runner): ...`、`feat(db): ...`、`feat(agent): ...`。

## 改了组件路径或 release 配置时

1. 同时改 `release-please-config.json`、`.release-please-manifest.json` 的键和 `.github/workflows/release.yml` 里 `steps.release.outputs['<路径>--…']` 的键。
2. 镜像相关：`docker-bake.hcl` 的 context / dockerfile，`tools/ci/docker-image-fingerprint.sh` 的输入路径。
3. 推送分支后 dry-run，确认组件识别正确、没有意外的 release PR：

   ```bash
   npx release-please release-pr --dry-run --repo-url=36node/cyclops --target-branch=<分支> --token="$(gh auth token)"
   ```

4. 本地 `docker buildx bake --print <target>` 看构建参数，必要时 `docker buildx bake <target>` 实际构建。
