---
name: release
description: Cyclops 的发版与镜像：release-please 组件、Conventional Commits 怎么写才会（或不会）触发发版、镜像 tag 和指纹，以及如何在合并前验证。
---

# 发版

详细流程见 `docs/runbooks/release.md` 和 `docs/runbooks/ci.md`。

## 统一版本

从 0.3.0 起采用根版本，见 `docs/adr/0009-unified-release-version.md`。release-please 只跟踪根路径 `.`，manifest 也只有 `.`；统一 Git tag 为 `vX.Y.Z`。根 package.json、admin、agent、gateway、CLI 和两个 chart 的版本由 extra-files 同步。

每次发布三个 Docker Hub 镜像、两个 chart 和 npm CLI。内部 private 包不单独发布。任何路径（含 services、packages/db）的 feat/fix/perf 都参与统一版本计算，不再要求改到 apps 才发版。

## 提交信息

Conventional Commits：feat/fix/perf 触发发版；纯结构调整用 refactor/chore。scope 描述改动范围，不决定发布组件。

## 修改发布配置

1. 同时核对 release-please-config.json、manifest 的根键和 release.yml 的根输出 release_created/tag_name/version。
2. 核对 extra-files 覆盖四个应用 package.json、两个 chart 的 version/appVersion。
3. 推送分支后对该分支执行 release-please release-pr --dry-run，确认版本、标题、文件更新和产物一致；令牌只通过环境传入，不输出。
4. 本地 docker buildx bake --print admin agent gateway 核对构建参数。
5. 旧 admin-v2.x Git 标签和 Docker Hub 对应镜像只能在 UAT、prod 均更新成功后清理（ADR-0009）；迁移的 Release-As: 0.3.0 只使用一次，不配置永久 release-as。
