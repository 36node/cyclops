# CI/CD Workflows

## 概览

本项目包含以下 GitHub Actions workflows：

| Workflow | 触发时机 | 功能 |
|----------|---------|------|
| `ci.yml` | push main / PR | 测试、构建、部署、通知 |
| `issue-link.yml` | PR opened/edited | 验证 PR 包含 ticket 链接 |
| `semantic-pr-title.yml` | PR opened/edited | 验证 PR 标题符合语义化规范 |

---

## CI Workflow (ci.yml)

### 设计目标

- **快速**：充分利用 Turbo 缓存，Docker 镜像并行构建
- **智能**：根据代码变化自动判断哪些需要测试和构建
- **全面**：在构建阶段完成代码检查、类型检查和单元测试，提前发现问题
- **自动部署**：构建成功后自动部署到对应环境
- **话题通知**：在飞书群创建话题，集中讨论 PR 相关信息

### 核心流程

```
┌─────────────────────────────────────────────────────────────┐
│  test-and-build job                                         │
│  ┌─────────────────────────────────────────────────────────┐│
│  │ Checkout + pnpm install                                 ││
│  │          ↓                                              ││
│  │ turbo build:ci --summarize (并行构建)                   ││
│  │          ↓                                              ││
│  │ Code check (Biome + typecheck)                          ││
│  │          ↓                                              ││
│  │ turbo test (单元测试)                                   ││
│  │          ↓                                              ││
│  │ Docker Buildx Bake (并行构建 admin + www + db 镜像)     ││
│  └─────────────────────────────────────────────────────────┘│
│  [services: Postgres 16 + Redis 7]                            │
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

#### test-and-build

测试、构建、发版镜像，合并在一个 Job 中避免重复拉取代码和安装依赖。

**Postgres Service**：Job 中启动 Postgres 16 容器，供数据库迁移和测试使用。

**Docker 并行构建**：使用 Docker Buildx Bake 同时构建 admin、www 和 db 镜像，配置文件为 `docker-bake.hcl`。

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

### 1. Test 和 Build 放在同一个 Job

避免重复拉取代码和安装依赖，节省时间。数据库迁移和测试利用 Postgres service container 提供数据库环境。

### 2. 使用 Turbo 自动判断构建范围

不使用 paths-filter，直接依赖 Turbo 的依赖图分析和缓存机制：
- Turbo 会根据文件内容哈希判断是否需要重新构建
- 缓存命中时秒级完成
- 逻辑简单，维护成本低

### 3. Docker Buildx Bake 并行构建

使用 `docker-bake.hcl` 配置文件，同时构建 admin、www 和 db 镜像：
- 并行构建，节省约 30-50% 时间
- 统一配置管理

### 4. 飞书话题与 CI 通知分离

飞书话题创建独立为 `pr-feishu-thread.yml`，仅在 PR opened 时执行一次：
- 避免 CI 每次运行都判断是否首次
- 话题创建和 CI 流程解耦

CI 的 notify job 只负责回复话题和更新 PR comment，消息格式统一：
- 成功时展示部署地址，失败时展示 Actions 详情链接
- 飞书回复和 PR comment 内容一致

### 5. 通知独立为单独 Job

notify job 独立运行在 `ubuntu-latest`，与构建/部署解耦：
- 不占用 self-hosted runner 资源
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

- `harbor.36node.com/haivivi-next/admin:sha-xxx`
- `harbor.36node.com/haivivi-next/www:sha-xxx`
- `harbor.36node.com/haivivi-next/db:sha-xxx`

---

## 部署地址

PR 部署地址格式：
- Admin: `http://admin.haivivi-next-pr-<number>.36node.com`
- WWW: `http://www.haivivi-next-pr-<number>.36node.com`
- DB: `http://db.haivivi-next-pr-<number>.36node.com`
