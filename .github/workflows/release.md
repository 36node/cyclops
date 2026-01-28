# Release Workflow

本项目使用 [Release Please](https://github.com/googleapis/release-please) 实现自动化版本管理和发布。

## 工作原理

```
push conventional commits 到 main
              ↓
   Release Please 分析 commit 历史
              ↓
   自动创建/更新 Release PR
              ↓
        合并 Release PR
              ↓
   ├─ 创建 Git Tag (admin-v1.0.0 / www-v1.0.0)
   ├─ 创建 GitHub Release
   ├─ 更新 CHANGELOG.md
   └─ 构建并推送 Docker 镜像
```

## 版本管理

项目采用 **独立版本号** 策略，`admin` 和 `www` 各自维护独立的版本号。

| 应用 | Tag 格式 | Docker 镜像 |
|------|----------|-------------|
| Admin | `admin-v1.0.0` | `harbor.36node.com/haivivi/admin:1.0.0` |
| WWW | `www-v1.0.0` | `harbor.36node.com/haivivi/www:1.0.0` |

## Commit 规范

遵循 [Conventional Commits](https://www.conventionalcommits.org/) 规范：

```
<type>(<scope>): <description>

[optional body]

[optional footer]
```

### Type 类型

| Type | 说明 | 版本变化 |
|------|------|----------|
| `feat` | 新功能 | Minor (0.1.0 → 0.2.0) |
| `fix` | Bug 修复 | Patch (0.1.0 → 0.1.1) |
| `perf` | 性能优化 | Patch |
| `deps` | 依赖更新 | Patch |
| `docs` | 文档 | 不触发发布 |
| `chore` | 杂项 | 不触发发布 |
| `refactor` | 重构 | 不触发发布 |
| `test` | 测试 | 不触发发布 |
| `ci` | CI 配置 | 不触发发布 |

### Scope 范围

使用 scope 指定影响的应用：

```bash
# 只影响 admin
feat(admin): 新增用户管理页面
fix(admin): 修复登录问题

# 只影响 www
feat(www): 新增首页轮播
fix(www): 修复 SEO meta 标签

# 影响两者（修改公共 packages 或根目录）
feat: 更新设计组件库
fix: 修复通用工具函数
```

### Breaking Changes

添加 `!` 或在 footer 中添加 `BREAKING CHANGE:` 触发 Major 版本更新：

```bash
# 方式 1: 使用 !
feat(admin)!: 重构 API 接口

# 方式 2: 使用 footer
feat(admin): 重构 API 接口

BREAKING CHANGE: API 端点从 /api/v1 改为 /api/v2
```

## 发布流程

### 1. 日常开发

正常提交代码，遵循 conventional commits：

```bash
git commit -m "feat(admin): 新增报表导出功能"
git push origin main
```

### 2. Release PR

Release Please 会自动：
- 检测新的 commits
- 创建或更新 Release PR
- PR 标题格式：`chore(admin): release 1.2.0`

### 3. 审核与合并

Review Release PR 中的：
- 版本号变化
- CHANGELOG 内容
- 确认无误后合并

### 4. 自动发布

合并后自动：
- 创建 Git Tag
- 创建 GitHub Release
- 构建 Docker 镜像
- 推送到 Harbor

## 配置文件

| 文件 | 说明 |
|------|------|
| `release-please-config.json` | Release Please 配置 |
| `.release-please-manifest.json` | 当前版本清单 |
| `.github/workflows/release.yml` | Release workflow |

## Docker 镜像

发布时会同时推送：

```
harbor.36node.com/haivivi/admin:1.2.0    # 版本号
harbor.36node.com/haivivi/admin:latest   # 最新版

harbor.36node.com/haivivi/www:1.2.0
harbor.36node.com/haivivi/www:latest
```

## 手动触发

如需手动触发 release（不推荐），可以：

```bash
# 直接创建 tag
git tag admin-v1.2.0
git push origin admin-v1.2.0
```

## 常见问题

### Q: 如何跳过某个 commit 的发布？

使用不触发发布的 type，如 `chore`、`docs`、`ci` 等。

### Q: 两个应用如何同时发布？

如果 commit 没有指定 scope，或修改了公共 packages，两个应用都会触发发布。

### Q: 如何查看待发布的变更？

查看 Release Please 自动创建的 PR，里面包含完整的 CHANGELOG 预览。

### Q: 版本号从哪里读取？

从 `.release-please-manifest.json` 读取当前版本，发布后自动更新。
