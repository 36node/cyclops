---
name: release
description: Cyclops 的发版与镜像：release-please 组件、Conventional Commits 怎么写才会（或不会）触发发版、镜像 tag 和 CI 构建版本号，以及如何在合并前验证。
---

# 发版

详细流程见 `docs/runbooks/release.md` 和 `docs/runbooks/ci.md`。

## 统一版本

从 0.3.0 起采用根版本，见 `docs/adr/0009-unified-release-version.md`。release-please 只跟踪根路径 `.`，manifest 也只有 `.`；统一 Git tag 为 `vX.Y.Z`。根 package.json、admin、agent、gateway、CLI 和 chart 的版本由 extra-files 同步。

每次发布三个 Docker Hub 镜像、一个 chart（控制端和 agent 合一，ADR-0012）和 npm CLI。内部 private 包不单独发布。任何路径（含 services、packages/db）的 feat/fix/perf 都参与统一版本计算，不再要求改到 apps 才发版。

CI（ci.yml）不发版，只给 PR 预览和 UAT 往内部 Harbor 推构建版本 `x.y.z-sha-<提交短 SHA>`：chart 和三个镜像同号，chart 的镜像默认 tag 是 appVersion，部署只传 chart 版本，不单独传 image.tag。同一版本已存在就跳过，不覆盖。见 `docs/runbooks/ci.md`。

## 提交信息

Conventional Commits：feat/fix/perf 触发发版；纯结构调整用 refactor/chore。scope 描述改动范围，不决定发布组件。

## 修改发布配置

1. 同时核对 release-please-config.json、manifest 的根键和 release.yml 里 `Resolve release` 步骤的输出 release_created/tag/version/latest（下游作业只读这一步，自动发版时它取自 Release Please 的 release_created/tag_name/version）。
   不要写 `"separate-pull-requests": false`：单个包时它让发版 PR 的分支不带组件名，合并后 Release Please 认不出来，不打 tag 也不发布（0.3.0 就是这样，见 `docs/runbooks/release.md`）。
2. 核对 extra-files 覆盖四个应用 package.json、chart（`infra/helm/cyclops/Chart.yaml`）的 version/appVersion。
3. 推送分支后对该分支执行 release-please release-pr --dry-run，确认版本、标题、文件更新和产物一致，并确认发版 PR 的分支是 `release-please--branches--main--components--cyclops`；令牌只通过环境传入，不输出。dry-run 只能证明能生成发版 PR，证明不了合并后能被认出来：分支名里的组件要和 package-name 一致，后者才成立。
4. 本地 docker buildx bake --print admin agent gateway 核对构建参数。
5. tag 或产物没发出去时按 `docs/runbooks/release.md` 的「手动补发」做：先建 tag 和 Release，再把发版 PR 的标签改成 `autorelease: tagged`，最后带 `tag` 手动触发 Release workflow。
6. 旧 admin-v2.x Git 标签和 Docker Hub 对应镜像只能在 UAT、prod 均更新成功后清理（ADR-0009）；迁移的 Release-As: 0.3.0 只使用一次，不配置永久 release-as。
