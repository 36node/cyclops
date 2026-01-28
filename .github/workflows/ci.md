# CI/CD Workflows

## 概览

本项目包含以下 GitHub Actions workflows：

| Workflow | 触发时机 | 功能 |
|----------|---------|------|
| `ci.yml` | push main / PR | 测试、构建、部署、通知 |
| `pr-clean.yml` | PR closed | 清理 PR 部署环境 |
| `issue-link.yml` | PR opened/edited | 验证 PR 包含 ticket 链接 |
| `semantic-pr-title.yml` | PR opened/edited | 验证 PR 标题符合语义化规范 |

---

## CI Workflow (ci.yml)

### 设计目标

- **快速**：充分利用 Turbo 缓存，Docker 镜像并行构建
- **智能**：根据代码变化自动判断哪些需要测试和构建
- **自动部署**：构建成功后自动部署到对应环境
- **话题通知**：在飞书群创建话题，集中讨论 PR 相关信息

### 核心流程

```
┌─────────────────────────────────────────────────────────────┐
│  test-and-build job                                         │
│  ┌─────────────────────────────────────────────────────────┐│
│  │ Checkout + pnpm install                                 ││
│  │          ↓                                              ││
│  │ Code check (Biome)                                      ││
│  │          ↓                                              ││
│  │ turbo test (自动判断哪些需要测试)                        ││
│  │          ↓                                              ││
│  │ turbo build:ci --summarize (并行构建)                   ││
│  │          ↓                                              ││
│  │ Docker Buildx Bake (并行构建 admin + www 镜像)          ││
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
│  notify job (仅 PR)                                         │
│  ┌─────────────────────────────────────────────────────────┐│
│  │ 首次部署:                                               ││
│  │   - 飞书创建话题 (PR title 作为标题)                     ││
│  │   - 飞书回复 PR body                                    ││
│  │   - 飞书回复部署地址                                    ││
│  │   - PR comment 保存 message_id + 部署地址               ││
│  │ 后续部署:                                               ││
│  │   - 飞书回复重新部署通知                                 ││
│  └─────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────┘
```

### Jobs 说明

#### test-and-build

测试、构建、发版镜像，合并在一个 Job 中避免重复拉取代码和安装依赖。

**Docker 并行构建**：使用 Docker Buildx Bake 同时构建 admin 和 www 镜像，配置文件为 `docker-bake.hcl`。

#### deploy

构建成功后自动部署：
- 通过 SSH 连接部署服务器
- 执行 Ansible playbook 部署到 Kubernetes
- 部署环境根据触发方式动态决定

| 触发方式 | deploy 名称 | 示例 |
|----------|-------------|------|
| PR | `pr-<number>` | `pr-123` |
| push main | `uat` | `uat` |
| push release/v1 | `release-v1` | `release-v1` |

#### notify

PR 场景下的通知：
- **首次部署**：在飞书群创建话题，发送 PR 信息和部署地址
- **后续部署**：在话题内回复重新部署通知
- 使用 PR comment 存储 `feishu_message_id` 用于后续回复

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
    pattern: '<!-- feishu_message_id: ([\\w-]+) -->'
# 输出: value, found
```

---

## 关键设计决策

### 1. Test 和 Build 放在同一个 Job

避免重复拉取代码和安装依赖，节省时间。

### 2. 使用 Turbo 自动判断构建范围

不使用 paths-filter，直接依赖 Turbo 的依赖图分析和缓存机制：
- Turbo 会根据文件内容哈希判断是否需要重新构建
- 缓存命中时秒级完成
- 逻辑简单，维护成本低

### 3. Docker Buildx Bake 并行构建

使用 `docker-bake.hcl` 配置文件，同时构建 admin 和 www 镜像：
- 并行构建，节省约 30-50% 时间
- 统一配置管理

### 4. 飞书话题通知

使用飞书 Open API（不是 Webhook）实现话题功能：
- 首次部署创建话题
- 后续更新在话题内回复
- 通过 `reply_in_thread: true` 确保在话题内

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

- `harbor.36node.com/haivivi/admin:sha-xxx`
- `harbor.36node.com/haivivi/www:sha-xxx`

---

## 部署地址

PR 部署地址格式：
- Admin: `http://admin.haivivi-next-pr-<number>.36node.com`
- WWW: `http://www.haivivi-next-pr-<number>.36node.com`
