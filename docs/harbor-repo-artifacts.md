# Harbor 仓库与镜像版本功能

本文档描述 Harbor 容器仓库管理功能中，仓库列表与历史镜像版本查看的实现方案。

---

## 功能概览

- 列出 Harbor 项目下的所有仓库，支持分页与名称模糊搜索
- 每个仓库展示最近 5 个 tag（通过artifact获取，同一artifact下不同的tag需要展开显示，即 tag-1、tag-2属于同一artifact，展示时需要按照2个tag占位进行考虑）
- 点击「查看历史镜像」弹出对话框，列出最近 7 条 tag 记录（同一artifact下不同的tag需要展开显示）
- 每条记录显示 tag、推送时间、sha256 前 7 位（取 `sha256:` 后的部分）、引用数，并支持一键复制完整 digest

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

## 注意事项

1. **Harbor 分页从 1 开始**：项目其他 service 使用 0-based `page`，Harbor API 是 1-based。`listRepos` 中已做 `page + 1` 转换；`listArtifacts`/`listArtifactsPaged` 内部直接使用传入的 `page`，调用方需传 1-based 值。

2. **digest 截断显示**：界面只展示 `sha256:<hash>` 中 hash 部分的前 7 位（`digest.split(":")[1].slice(0, 7)`），完整 digest 通过复制获得。

3. **复制兜底**：`copyDigest` 优先使用 `navigator.clipboard.writeText`；在非 HTTPS 或旧浏览器环境下不可用时，回退到 `document.execCommand("copy")`（创建临时 `<textarea>` 写入对话框容器）。
