# CI/CD Workflows

## 概览

本项目包含以下 GitHub Actions workflows：

| Workflow | 触发时机 | 功能 |
|----------|---------|------|
| `ci.yml` | push main / PR | 测试、构建、部署、通知 |
| `pr-feishu-thread.yml` | PR opened | 创建飞书话题并记录 message id |
| `pr-clean.yml` | PR closed | 清理 PR 临时环境 |

---

## CI Workflow (ci.yml)

### 设计目标

- **快速**：充分利用 Turbo 远程缓存，并通过镜像输入指纹跳过无变化的 Docker 构建
- **智能**：根据镜像输入内容判断哪些镜像需要构建，未变化的镜像直接远程 retag
- **全面**：在 CI 中完成数据库迁移、代码检查、类型检查和单元测试，提前发现问题
- **自动部署**：构建成功后自动部署到对应环境
- **话题通知**：在飞书群创建话题，集中讨论 PR 相关信息

### 核心流程

```
┌─────────────────────────────────────────────────────────────┐
│  test job                                                   │
│  ┌─────────────────────────────────────────────────────────┐│
│  │ Checkout + pnpm install                                 ││
│  │          ↓                                              ││
│  │ pnpm db:migrate                                         ││
│  │          ↓                                              ││
│  │ Code check (Biome + typecheck)                          ││
│  │          ↓                                              ││
│  │ turbo test (单元测试)                                   ││
│  └─────────────────────────────────────────────────────────┘│
│  [services: Postgres 16 + Redis 7]                            │
└─────────────────────────────────────────────────────────────┘
                              │
                              │ 并行
                              ↓
┌─────────────────────────────────────────────────────────────┐
│  docker job                                                 │
│  ┌─────────────────────────────────────────────────────────┐│
│  │ Checkout + pnpm install                                 ││
│  │          ↓                                              ││
│  │ turbo build:ci --summarize                              ││
│  │          ↓                                              ││
│  │ Docker metadata: admin + runner + db                    ││
│  │          ↓                                              ││
│  │ Compute image fingerprints                              ││
│  │          ↓                                              ││
│  │ Harbor 有 input-<sha> → imagetools retag                ││
│  │ Harbor 无 input-<sha> → bake 缺失目标并推送指纹标签      ││
│  └─────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────┘
                              ↓
┌─────────────────────────────────────────────────────────────┐
│  deploy job                                                 │
│  ┌─────────────────────────────────────────────────────────┐│
│  │ SSH + Ansible 部署到 Kubernetes                         ││
│  │ PR → pr-<number> / main → uat / 其他 → <branch-name>    ││
│  └─────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────┘
                              ↓
┌─────────────────────────────────────────────────────────────┐
│  notify job                                                 │
│  ┌─────────────────────────────────────────────────────────┐│
│  │ 构建通知内容（成功→部署地址 / 失败→Actions 链接）       ││
│  │          ↓                                              ││
│  │ UAT (push main): 飞书群发消息                           ││
│  │ PR: 飞书话题回复 + 更新 PR comment                      ││
│  └─────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────┘

独立 workflow:
┌─────────────────────────────────────────────────────────────┐
│  pr-feishu-thread (仅 PR opened 时执行一次)                  │
│  ┌─────────────────────────────────────────────────────────┐│
│  │ 飞书创建话题 (PR title) → 回复 PR body                  ││
│  │ PR comment 保存 feishu_message_id                       ││
│  └─────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────┘
```

### Jobs 说明

#### test

执行数据库迁移、代码检查、类型检查和单元测试。

**Postgres Service**：Job 中启动 Postgres 16 容器，供数据库迁移和测试使用。

**Redis Service**：Job 中启动 Redis 7 容器，供服务测试使用。

#### docker

构建并推送 Docker 镜像，与 `test` job 并行运行。

**Turbo 构建产物**：先执行 `pnpm turbo build:ci --summarize`，利用远程缓存恢复或生成 `admin`、`runner` 和 `db` 所需产物。

**镜像输入指纹**：执行 `scripts/docker-image-fingerprint.sh`，分别计算 `admin`、`runner`、`db` 的输入 SHA。指纹包含 Dockerfile、Docker `COPY` 的运行时输入，以及 Dockerfile `FROM` 基础镜像的 registry manifest。

**远程 retag**：如果 Harbor 中已存在 `input-<sha>` 标签，使用 `docker buildx imagetools create` 将该 manifest retag 到当前 commit/PR/branch/semver 标签，不重新构建。

**选择性构建**：如果某个 `input-<sha>` 标签不存在，只对缺失目标执行 Docker Buildx Bake，并额外推送 `input-<sha>` 标签供后续复用。配置文件为 `docker-bake.hcl`。

---

## 本地开发

### 数据库初始化

```bash
# 一键初始化：迁移
pnpm db:migrate
```

### 代码检查

```bash
# 手动运行
pnpm check

# 每次 commit 前自动运行（通过 husky pre-commit hook）
git commit -m "feat: xxx"  # 自动触发 pnpm check
```

---

## 本地 Actions

封装了可复用的 composite actions：

### `.github/actions/feishu-send`

发送消息到飞书群聊（创建话题）

```yaml
- uses: ./.github/actions/feishu-send
  with:
    app_id: ${{ secrets.FEISHU_APP_ID }}
    app_secret: ${{ secrets.FEISHU_APP_SECRET }}
    chat_id: ${{ secrets.FEISHU_CHAT_ID }}
    msg_type: text  # 或 post
    content: '消息内容'
# 输出: message_id
```

### `.github/actions/feishu-reply`

回复飞书消息（在话题内）

```yaml
- uses: ./.github/actions/feishu-reply
  with:
    app_id: ${{ secrets.FEISHU_APP_ID }}
    app_secret: ${{ secrets.FEISHU_APP_SECRET }}
    message_id: ${{ steps.xxx.outputs.message_id }}
    content: '回复内容'
    reply_in_thread: 'true'  # 默认 true
```

### `.github/actions/pr-comment-data`

从 PR comments 中提取数据

```yaml
- uses: ./.github/actions/pr-comment-data
  id: extract
  with:
    pattern: '<!-- feishu_message_id: ([\w-]+) -->'
# 输出: value, found
```

---

## 关键设计决策

### 1. Test 和 Docker 分离并行

`test` 和 `docker` 分成两个 Job 并行运行，分别负责质量检查/测试和镜像构建/推送。部署阶段依赖两个 Job 都成功。

数据库迁移和测试利用 Postgres service container 提供数据库环境，Redis service container 提供缓存/队列相关测试环境。

### 2. 使用 Turbo 加速构建产物

不使用 paths-filter，直接依赖 Turbo 的依赖图分析和缓存机制生成应用构建产物：
- Turbo 会根据文件内容哈希判断是否需要重新执行 package build
- 缓存命中时秒级完成
- 逻辑简单，维护成本低

### 3. 使用镜像输入指纹跳过 Docker 构建

Docker 镜像是否可复用由每个镜像的输入指纹决定，而不是直接依赖 Turbo cache 命中状态：
- `admin` 指纹包含 `apps/admin/Dockerfile`、`.next/standalone`、`.next/static`、`apps/admin/data` 和基础镜像 manifest
- `runner` 指纹包含 `apps/runner/Dockerfile`、`apps/runner/package.json`、`apps/runner/dist`、`packages/db/generated` 和基础镜像 manifest
- `db` 指纹包含 `packages/db/Dockerfile`、`packages/db/prisma`、`packages/db/prisma.config.ts`、`packages/db/package.json` 和基础镜像 manifest
- 命中 `input-<sha>` 时只 retag；未命中时只 bake 缺失目标，并推送新的 `input-<sha>` 标签

### 4. Docker Buildx Bake 统一构建配置

使用 `docker-bake.hcl` 配置文件构建 admin、runner 和 db 镜像：
- 多个 cache miss 目标可由 Bake 统一调度
- 统一配置管理
- 新构建的镜像同时推送常规标签和 `input-<sha>` 指纹标签

### 5. 飞书话题与 CI 通知分离

飞书话题创建独立为 `pr-feishu-thread.yml`，仅在 PR opened 时执行一次：
- 避免 CI 每次运行都判断是否首次
- 话题创建和 CI 流程解耦

CI 的 notify job 只负责回复话题和更新 PR comment，消息格式统一：
- 成功时展示部署地址，失败时展示 Actions 详情链接
- 飞书回复和 PR comment 内容一致

### 6. 通知独立为单独 Job

notify job 独立于构建和部署逻辑：
- 构建、部署完成后统一汇总状态
- 部署失败不影响通知逻辑

---

## Turbo 远程缓存配置

使用 self-hosted runner 预设的环境变量连接 turborepo-remote-cache 服务：

```yaml
# 以下环境变量在 self-hosted runner 中已预设
# 参考: cluster/playbooks/sites/arc/deploy-haivivi.yaml
TURBO_API: http://turborepo-remote-cache:3000
TURBO_TOKEN: <从 vault 读取>
TURBO_TEAM: haivivi
```

---

## 需要配置的 Secrets

| Secret | 说明 |
|--------|------|
| `HARBOR_USERNAME` | Harbor 用户名 |
| `HARBOR_PASSWORD` | Harbor 密码 |
| `DEPLOY_KEY` | SSH 私钥（用于连接部署服务器） |
| `DEPLOY_HOST` | 部署服务器地址 |
| `DEPLOY_PORT` | 部署服务器 SSH 端口 |
| `DEPLOY_USERNAME` | 部署服务器用户名 |
| `FEISHU_APP_ID` | 飞书应用 App ID |
| `FEISHU_APP_SECRET` | 飞书应用 App Secret |
| `FEISHU_CHAT_ID` | 飞书群聊 ID |
| `ADVENTURER_BASE_URL` | Adventurer API 地址 |
| `ADVENTURER_API_KEY` | Adventurer API Key |

> 注意：Turbo 缓存相关配置（TURBO_API、TURBO_TOKEN、TURBO_TEAM）已在 runner pod 中预设，无需在 GitHub Secrets 中配置。

### 配置 Secrets

1. 编辑 `.github/.secrets` 文件，填入实际值
2. 运行 `scripts/setup-github.sh` 自动设置到 GitHub

```bash
./scripts/setup-github.sh
```

---

## 镜像产物

- `harbor.36node.com/cyclops/admin:sha-xxx`
- `harbor.36node.com/cyclops/runner:sha-xxx`
- `harbor.36node.com/cyclops/db:sha-xxx`

每个镜像还会维护一个输入指纹标签：

- `harbor.36node.com/cyclops/admin:input-<sha>`
- `harbor.36node.com/cyclops/runner:input-<sha>`
- `harbor.36node.com/cyclops/db:input-<sha>`

---

## 部署地址

PR 部署地址格式：
- Admin: `http://admin.cyclops-pr-<number>.36node.com`
- DB: `http://db.cyclops-pr-<number>.36node.com`
