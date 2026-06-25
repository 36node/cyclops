# Harbor 仓库与镜像版本功能

本文档描述 Harbor 容器仓库管理功能中，仓库列表与历史镜像版本查看的实现方案。

---

## 功能概览

- 列出 Harbor 项目下的所有仓库，支持分页与名称模糊搜索
- 每个仓库展示最近 5 个 tag（通过artifact获取，同一artifact下不同的tag需要展开显示，即 tag-1、tag-2属于同一artifact，展示时需要按照2个tag占位进行考虑）
- 点击「查看历史镜像」弹出对话框，列出最近 7 条 tag 记录（同一artifact下不同的tag需要展开显示）
- 每条记录显示 tag、推送时间、sha256 前 7 位（取 `sha256:` 后的部分）、引用数，并支持一键复制完整 digest
- 历史镜像弹窗支持多选删除 tag；当仓库下已无任何 tag 时，级联删除 Harbor repository

---

## 数据层

### 类型定义（`packages/services/container/types.ts`）

| 类型             | 说明                                                                          |
| ---------------- | ----------------------------------------------------------------------------- |
| `HarborRepo`     | Harbor API 原始 repo 结构                                                     |
| `HarborArtifact` | Harbor API 原始 artifact 结构，含 `tags[]`、`digest`、`push_time`             |
| `Repo`           | 前端展示用，`name`（`project/repo` 格式）、`projectName`、`tags`、`updatedAt` |
| `Artifact`       | 前端展示用，`digest`、`tags`、`updatedAt`                                     |
| `Tag`            | 展开后的单 tag 行，`digest`、`name`、`updatedAt`、`refCount`                  |
| `Paged<T>`       | 分页响应，`{ data: T[]; total: number }`                                      |

**`listTags` 展开规则**：Harbor artifact 的 `tags[]` 展开为多条 `Tag` 记录，每条对应一个 tag name；无 tag 的 artifact 忽略不计。

---

## 删除历史镜像

### API 映射

| 操作 | Harbor API | 实现位置 |
| --- | --- | --- |
| 删除单个 tag | `DELETE /projects/{project_name}/repositories/{repository_name}/artifacts/{reference}/tags/{tag_name}` | `deleteTag` |
| 获取单个 artifact 详情 | `GET /projects/{project_name}/repositories/{repository_name}/artifacts/{reference}?with_tag=true` | `getArtifact`（404 返回 `null`） |
| 删除单个 artifact | `DELETE /projects/{project_name}/repositories/{repository_name}/artifacts/{reference}` | `deleteArtifact` |
| 列出仓库下所有 untagged digest | `GET /projects/{project_name}/repositories/{repository_name}/artifacts?with_tag=true`（分页） | `listUntaggedDigests` |
| 检查仓库是否还有 tag | `GET /projects/{project_name}/repositories/{repository_name}/artifacts?with_tag=true` | `hasAnyTag` |
| 删除仓库 | `DELETE /projects/{project_name}/repositories/{repository_name}` | `deleteRepo` |

删除粒度以 tag 为准：UI 传入 `{ digest, name }`，service 使用 digest 作为 `reference` 删除指定 tag。`repoName`、`reference`、`tagName` 都作为独立 path segment 使用 `encodeURIComponent`，避免 digest 中的 `:` 或 tag 名特殊字符破坏 Harbor 路由。

### 删除流程

1. `HistoryImageDialog` 使用受控 `Set` 保存选中的 tag key（`${digest}|${name}`）。
2. 点击删除后调用 `deleteTagsAction(projectName, repoShortName, items)`。
3. action **按 digest 分组**，对每个 artifact 依次：
   - 串行 `deleteTag` 该 artifact 选中的全部 tag，成功写入 `succeeded[]`，失败写入 `failed[]`；
   - 该 artifact 的全部选中 tag 都成功后，立即 `getArtifact` 检查剩余 tag。剩余 = 0 → `deleteArtifact` 清掉该 artifact；剩余 > 0 → 保留；404 → 视为已被并发删除，跳过。
   - 上一步任何失败都不阻断其它 artifact 的处理；错误信息计入 `untaggedCleanupErrors`。
4. 当所有 tag 都删除成功后，调用 `hasAnyTag` 分页扫描仓库剩余 tag：
   - 仍有 tag：弹窗保持打开，重拉历史版本列表并刷新外层数据。
   - 已无 tag：
     - **4a** 先调用 `listUntaggedDigests` + 逐个 `deleteArtifact` 清理历史残留的 untagged artifact（CI 反复覆盖、之前批量删 tag 未清掉的 sha256）；任意失败计入 `untaggedCleanupErrors`，**不阻断** 4b。
     - **4b** 调用 `deleteRepo` 清理空仓库，成功后关闭弹窗并刷新外层数据。
     - `deleteRepo` 失败：通过 `repoDeleteError` 回传给 UI，提示“版本已全部删除，但镜像清理失败”，并刷新数据，避免静默掩盖验收点失败。
5. 若部分删除失败，UI 只取消已成功项的勾选，保留失败项供用户重试。

### 结果反馈

- 全部成功且仓库被删除：toast “镜像已删除”，关闭弹窗并 `router.refresh()`；`untaggedCleaned` 静默累计，不写入 toast。
- 全部成功但仓库仍有版本：toast “已删除 X 个版本”，弹窗保持打开并重拉列表；同样静默清理 untagged。
- `untaggedCleanupErrors` 非空：原 toast 升级为 `toast.warning`，追加“（N 个 untagged artifact 清理失败）”——只有清理失败才会暴露给用户。
- 部分成功：toast “成功 X 条，失败 Y 条”，只取消成功项勾选。
- 全部失败或 action 抛错：toast error，弹窗保持原状。
- 删除中会禁用勾选、复制、取消和删除按钮，避免重复提交。

### `DeleteTagsResult` 字段

| 字段 | 说明 |
| --- | --- |
| `succeeded` | 成功删除的 `{ digest, name }` 列表 |
| `failed` | 失败的 `{ digest, name, error }` 列表 |
| `repoDeleted` | `deleteRepo` 是否成功 |
| `repoDeleteError` | `deleteRepo` 失败时的错误信息 |
| `untaggedCleaned` | 成功清理的 untagged artifact 数（含同 artifact 全删后立即清 + `deleteRepo` 前清场） |
| `untaggedCleanupErrors` | untagged 清理路径上的错误信息，仅汇报，不阻断流程 |

---

## 注意事项

1. **Harbor 分页从 1 开始**：项目其他 service 使用 0-based `page`，Harbor API 是 1-based。`listRepos` 中已做 `page + 1` 转换；`listArtifacts`/`listArtifactsPaged` 内部直接使用传入的 `page`，调用方需传 1-based 值。

2. **digest 截断显示**：界面只展示 `sha256:<hash>` 中 hash 部分的前 7 位（`digest.split(":")[1].slice(0, 7)`），完整 digest 通过复制获得。

3. **复制兜底**：`copyDigest` 优先使用 `navigator.clipboard.writeText`；在非 HTTPS 或旧浏览器环境下不可用时，回退到 `document.execCommand("copy")`（创建临时 `<textarea>` 写入对话框容器）。

---

## 常见误区

### Harbor 不会自动回收 untagged artifact

**误区**：删 tag 后，对应 artifact 会被 Harbor 自动清理。

**实际行为**：

- `DELETE .../tags/{tag_name}` 只移除 tag 引用，artifact 实体（manifest + layers）保留。
- Harbor 默认 GC **不会**清理 untagged artifact；必须满足以下两个条件才会清：
  1. 在 Admin → Clean Up → Garbage Collection 勾选 **Allow garbage collection on untagged artifacts**；
  2. 手动触发 GC 或等待周期性调度。

**后果**（如不显式清理）：

- 仓库下会累积一堆 sha256 untagged artifact（CI 反复 push 同名 tag 覆盖即可制造）。
- `listTags` / `hasAnyTag` 只看带 tag 的 artifact，所以 UI 上看不到这些 untagged，但 Harbor 后台仍占用磁盘。
- `deleteRepo` 会级联删 metadata，但磁盘释放仍需依赖 Harbor GC。

**本项目的应用层兜底**（见上方「删除流程」步骤 3、4a）：

- 删 tag 时按 digest 分组，artifact 全部 tag 被删后立即 `deleteArtifact`；
- `deleteRepo` 前再 `listUntaggedDigests` + 逐个 `deleteArtifact` 清场历史残留。

注意应用层只能"应删尽删"，无法替代 Harbor 自身的 GC（GC 才会真正回收磁盘空间）。
