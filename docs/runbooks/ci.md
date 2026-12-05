# CI/CD Workflows

> **注意（2026-12-05）**：`runner`、镜像推送任务、BullMQ 队列和控制端的 Harbor 配置已经删除（[ADR-0005](../adr/0005-no-built-in-registry.md)）。本文里提到 runner、`SHARE_PATH`、`HARBOR_*`、「资源 - 仓库」的段落是历史内容，还没有重写。

> **注意（2026-11）**：应用部署已改为「`.cyclops/` 声明 + 集群 agent」（[ADR-0002](../adr/0002-declarative-deploy-with-agents.md)、[应用部署](../architecture/deploy/overview.md)、[agent 手册](./agent.md)）。本文里关于 runner 执行 playbook、cluster 镜像、kubeconfig / vault、应用配置和 webhook 的内容描述的是已删除的旧链路，尚未改写。

## 概览

本项目包含以下 GitHub Actions workflows：

| Workflow               | 触发时机       | 功能                          |
| ---------------------- | -------------- | ----------------------------- |
| `ci.yml`               | push main / PR | 测试、构建、部署、通知        |
| `pr-feishu-thread.yml` | PR opened      | 创建飞书话题并记录 message id |
| `pr-clean.yml`         | PR closed      | 清理 PR 临时环境              |

---

## CI Workflow (ci.yml)

### 设计目标

- **快速**：充分利用 Turbo 远程缓存，并通过镜像输入指纹跳过无变化且未过期的 Docker 构建
- **智能**：根据镜像输入内容和分支 TTL 策略判断哪些镜像需要构建，未变化的镜像直接远程 retag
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
│  │ Code check (Biome + typecheck + lint:deps + lint:docs)  ││
│  │          ↓                                              ││
│  │ turbo test (单元测试，PR 上 --affected)                 ││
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
│  │ Harbor 有 input-<sha> 且未过期 → imagetools retag       ││
│  │ Harbor 无 input-<sha> 或已过期 → bake 并推送指纹标签     ││
│  └─────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────┘
                              ↓
┌─────────────────────────────────────────────────────────────┐
│  deploy job                                                 │
│  ┌─────────────────────────────────────────────────────────┐│
│  │ Cyclops API 部署（stage）                               ││
│  │ PUT 应用配置 → 获取 webhook → POST deploy → 等待任务    ││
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

执行数据库迁移、代码检查、类型检查和单元测试。PR 上类型检查和单元测试只跑受影响的包（见[关键设计决策 8](#8-pr-上-typecheck--test-只跑受影响的包)）。

**Postgres Service**：Job 中启动 Postgres 16 容器，供数据库迁移和测试使用。

**Redis Service**：Job 中启动 Redis 7 容器，供服务测试使用。

#### docker

构建并推送 Docker 镜像，与 `test` job 并行运行。

**Turbo 构建产物**：先执行 `pnpm turbo build:ci --summarize`，利用远程缓存恢复或生成 `admin`、`runner`、`db` 和 `playground` 所需产物。

**镜像输入指纹**：执行 `tools/ci/docker-image-fingerprint.sh`，分别计算 `admin`、`runner`、`db`、`cluster`、`playground` 的输入 SHA。指纹包含 Dockerfile、Docker `COPY` 的运行时输入，以及 Dockerfile `FROM` 基础镜像的 registry manifest。

**远程 retag**：如果 Harbor 中已存在 `input-<sha>` 标签且 TTL 策略未要求重建，使用 `docker buildx imagetools create` 将该 manifest retag 到当前 commit/PR/branch/semver 标签，不重新构建。

**选择性构建**：如果某个 `input-<sha>` 标签不存在，只对缺失目标执行 Docker Buildx Bake，并额外推送 `input-<sha>` 标签供后续复用。配置文件为 `docker-bake.hcl`。

**TTL 强制重建**：对 `IMAGE_REBUILD_BRANCHES` 匹配的 `push` 分支，已存在的 `input-<sha>` 会读取 Harbor artifact 的 `push_time`；如果超过 `IMAGE_REBUILD_TTL_DAYS`，则重新 bake 并覆盖同名指纹标签。PR 不执行 TTL 检查，仍按原逻辑复用匹配的 `input-<sha>`。

#### deploy

用 cyclops 部署 cyclops 自己（[ADR-0002](../adr/0002-declarative-deploy-with-agents.md)），通过本仓库的 action `.github/actions/deploy`（用法见[给应用接入 cyclops](./onboard-app.md)）：

1. **解析部署名**：PR → `pr-<number>`，main → `uat`，其他分支 → 分支名（转成小写字母、数字和 `-`）。
2. **检查是否部署**：仓库变量 `CYCLOPS_DEPLOY_ENV`（目标集群 id）没设置时跳过；部署名是 `uat` 而 `CYCLOPS_DEPLOY_UAT` 不是 `true` 时跳过（UAT 切换前的保护）。
3. **发布并部署**：action 把仓库根目录的 `.cyclops/` 发布成版本 `0.0.0-<部署名>.<run number>`，profile 是部署名（由 `preview` 复制而来），镜像 tag 用 docker job 输出的指纹标签，然后让目标集群的 agent 部署并等待结果。release 和 namespace 是 `cyclops-<部署名>`。CLI 镜像用同一次构建出来的。

需要的配置：secret `CYCLOPS_BASE_URL`（控制端地址）、`CYCLOPS_DEPLOY_TOKEN`（应用 `cyclops` 的部署 token，签发时勾选目标集群）、Harbor 账号；仓库变量 `CYCLOPS_DEPLOY_ENV`、`CYCLOPS_DEPLOY_UAT`。

PR 关闭时，`pr-clean.yml` 用同一个 action 卸载 `pr-<number>`（从没部署过不算失败）。它没有构建产物，用的是 main 分支 CI 推的 `cli:main`，所以这个改动合并到 main、CI 跑过一次之后才能工作。

action 的脚本（`.github/actions/deploy/run.sh`）在本机用 `just e2e 6` 验收。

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
    msg_type: text # 或 post
    content: "消息内容"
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
    content: "回复内容"
    reply_in_thread: "true" # 默认 true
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
- `db` 指纹包含 `packages/db/Dockerfile`、`packages/db/prisma`、`packages/db/prisma.config.ts`、`packages/db/package.json`、`packages/db/studio-proxy.ts` 和基础镜像 manifest
- `cluster` 指纹包含 `apps/sample-app-cluster` 下的 runtime image Dockerfile、Ansible 配置、playbooks、roles、inventories、charts 和 Python/collection 依赖声明
- `mqtt-subscriber` 指纹包含 `apps/mqtt-subscriber/Dockerfile`、`apps/mqtt-subscriber/package.json`、`apps/mqtt-subscriber/dist` 和基础镜像 manifest
- `mqtt-producer` 指纹包含 `apps/mqtt-producer/Dockerfile`、`apps/mqtt-producer/package.json`、`apps/mqtt-producer/dist` 和基础镜像 manifest
- `playground` 指纹包含 `apps/playground/Dockerfile`、`apps/playground/.next/standalone`、`apps/playground/.next/static` 和基础镜像 manifest
- 命中 `input-<sha>` 且 TTL 未过期时只 retag；未命中时只 bake 缺失目标，并推送新的 `input-<sha>` 标签
- `push` 分支匹配 `IMAGE_REBUILD_BRANCHES` 时会检查指纹标签年龄，超过 `IMAGE_REBUILD_TTL_DAYS` 的镜像强制重建；PR 不检查 TTL

### 4. 指纹镜像 TTL 配置

TTL 策略通过 workflow 顶层环境变量配置，默认值如下：

```yaml
IMAGE_REBUILD_TTL_DAYS: "7"
IMAGE_REBUILD_BRANCHES: "main,milestone/*,release/*"
```

`IMAGE_REBUILD_BRANCHES` 支持逗号、空格或换行分隔的列表，并支持 shell wildcard，例如 `main,release/*`。该策略只作用于 `push` 事件；`pull_request` 事件始终复用匹配的 `input-<sha>`，不会因为 TTL 过期而重建。

构建摘要中的状态含义：

- `retagged`：命中可复用的 `input-<sha>`，只远程 retag。
- `built`：未找到 `input-<sha>`，执行 Docker Buildx Bake。
- `expired-rebuilt`：命中 `input-<sha>`，但匹配分支上的标签超过 TTL，执行 Docker Buildx Bake 并刷新指纹标签。

### 5. Docker Buildx Bake 统一构建配置

使用 `docker-bake.hcl` 配置文件构建 admin、runner、db、cluster 和 playground 镜像：

- 多个 cache miss 目标可由 Bake 统一调度
- 统一配置管理
- 新构建的镜像同时推送常规标签和 `input-<sha>` 指纹标签

### 6. 飞书话题与 CI 通知分离

飞书话题创建独立为 `pr-feishu-thread.yml`，仅在 PR opened 时执行一次：

- 避免 CI 每次运行都判断是否首次
- 话题创建和 CI 流程解耦

CI 的 notify job 只负责回复话题和更新 PR comment，消息格式统一：

- 成功时展示部署地址，失败时展示 Actions 详情链接
- 飞书回复和 PR comment 内容一致

### 7. 通知独立为单独 Job

notify job 独立于构建和部署逻辑：

- 构建、部署完成后统一汇总状态
- 部署失败不影响通知逻辑

### 8. PR 上 typecheck / test 只跑受影响的包

`tools/ci/turbo-affected.sh` 决定 turbo 的运行范围，结果写到 `Turbo scope` 步骤的 output：

- PR：`turbo run typecheck|test --affected`，`TURBO_SCM_BASE` 是 PR 分支和目标分支的 merge-base。turbo 按依赖图选出改动的包及其下游；被选中包的上游任务（`dependsOn: ^typecheck`）照常排进来，通常命中远程缓存
- push 到 main 等分支：全量
- PR 改了全局文件时也全量：根 `package.json`（typescript、vitest、pnpm overrides 都在这里）、`pnpm-lock.yaml`、`pnpm-workspace.yaml`、`mise.toml`、`turbo.json`、`ci.yml` 和脚本自身。turbo 只把 `turbo.json` 当全局输入，其余这些改了只会标记根包 `//`，不处理的话各包检查会被跳过

新增会影响所有包的根目录文件时，记得加进脚本的 `GLOBAL_FILES`。Biome、`lint:deps`、`lint:docs` 本来就很快，仍然跑全量。

本地预览某个分支会跑哪些包：

```bash
TURBO_SCM_BASE=$(git merge-base origin/main HEAD) pnpm turbo run typecheck test --affected --dry
```

---

## Turbo 远程缓存配置

使用 self-hosted runner 预设的环境变量连接 turborepo-remote-cache 服务：

```yaml
# 以下环境变量在 self-hosted runner 中已预设
# arc-runners-36node 需预设这些环境变量
TURBO_API: http://turborepo-remote-cache:3000
TURBO_TOKEN: <从 k8s secret turborepo-remote-cache-token 读取>
TURBO_TEAM: 36node
```

runner 由 [36node/cluster](https://github.com/36node/cluster) 仓库管理：values 在 `inventories/z-aliyun-stage/group_vars/all/arc.yaml`，playbook 是 `playbooks/sites/arc/deploy-36node.yaml`，部署在 z-aliyun-stage 集群的 `arc-runners` 命名空间。

---

## 需要配置的 Secrets

| Secret                       | 说明                                             |
| ---------------------------- | ------------------------------------------------ |
| `HARBOR_USERNAME`            | `harbor.36node.com` 用户名                                    |
| `HARBOR_PASSWORD`            | `harbor.36node.com` 密码                                      |
| `CYCLOPS_BASE_URL`           | 负责 `z-aliyun-stage` 部署的 Cyclops 控制端地址|
| `CYCLOPS_CI_RUNNER_API_TOKEN`| 与 `CYCLOPS_BASE_URL` 控制端匹配的 CI Runner API token（部署/清理）|
| `FEISHU_APP_ID`              | 飞书应用 App ID                                  |
| `FEISHU_APP_SECRET`          | 飞书应用 App Secret                              |
| `FEISHU_CHAT_ID`             | 飞书群聊 ID                                      |

> `DEPLOY_KEY` / `DEPLOY_HOST` / `DEPLOY_PORT` / `DEPLOY_USERNAME` 等 SSH 部署 secrets 已不再被 `ci.yml` 和 `pr-clean.yml` 使用。

> 注意：Turbo 缓存相关配置（TURBO_API、TURBO_TOKEN、TURBO_TEAM）已在 runner pod 中预设，无需在 GitHub Secrets 中配置。

### 配置 Secrets

`tools/ci/setup-github.sh` 内置了上表的清单，逐个设置到 GitHub。每个值依次从同名环境变量、`.github/.secrets`（gitignore，每行 `KEY=VALUE`）、交互输入（不回显）中取；直接回车表示跳过、保留现有值。默认不删除 GitHub 上的其他 secret。

```bash
tools/ci/setup-github.sh --check   # 查看哪些已配置、哪些缺失，不做修改
tools/ci/setup-github.sh           # 逐个设置
tools/ci/setup-github.sh --prune   # 设置后逐个确认删除清单外的 secret
```

新增或删掉 workflow 里的 `secrets.*` 时，同步改脚本里的 `SECRETS` 清单和上表。

---

## 镜像产物

每个镜像都会推送输入指纹标签，用于部署和缓存复用：

- `harbor.36node.com/cyclops/admin:input-<sha>`
- `harbor.36node.com/cyclops/runner:input-<sha>`
- `harbor.36node.com/cyclops/db:input-<sha>`
- `harbor.36node.com/cyclops/mqtt-subscriber:input-<sha>`
- `harbor.36node.com/cyclops/mqtt-producer:input-<sha>`
- `harbor.36node.com/cyclops/playground:input-<sha>`

同时也会推送 Git ref/版本标签，方便人工查看和定位：

- PR: `harbor.36node.com/cyclops/admin:pr-<number>`、`runner:pr-<number>`、`db:pr-<number>`、`mqtt-subscriber:pr-<number>`、`mqtt-producer:pr-<number>`、`playground:pr-<number>`
- 分支: `harbor.36node.com/cyclops/admin:main`、`runner:main`、`db:main`、`mqtt-subscriber:main`、`mqtt-producer:main`、`playground:main`
- 版本: `harbor.36node.com/cyclops/admin:<version>`、`runner:<version>`、`db:<version>`、`mqtt-subscriber:<version>`、`mqtt-producer:<version>`、`playground:<version>`

---

## 部署地址

main 部署为 `uat`，PR 部署为 `pr-<number>`，通知链接统一使用 HTTPS：

| 服务 | UAT | PR（以 #12 为例） |
| --- | --- | --- |
| Admin | `https://cyclops-uat.36node.com` | `https://cyclops-pr-12.36node.com` |
| DB | `https://cyclops-uat-db.36node.com` | `https://cyclops-pr-12-db.36node.com` |
| Playground | `https://cyclops-uat-playground.36node.com` | `https://cyclops-pr-12-playground.36node.com` |

## 新集群迁移前置条件

- CI、Release 镜像构建、PR 清理及飞书线程任务使用 `arc-runners-36node`（由 36node/cluster 仓库的 `playbooks/sites/arc/deploy-36node.yaml` 部署），提供 Docker（dind）和 Turbo 缓存环境；Release Please 仍使用 `ubuntu-latest`。
- 构建镜像推送至 `harbor.36node.com/cyclops`。Secret 名称保持不变，`HARBOR_USERNAME` / `HARBOR_PASSWORD` 需具备新 Harbor 的相应权限。
- 应用配置模板使用外部 playbook 镜像 `harbor.36node.com/36node/cluster:main`、inventory `z-aliyun-stage`、site `cyclops`，Helm registry 为 `harbor.36node.com`。外部镜像须包含该 inventory，并配置新镜像仓库、上述 Ingress 域名及 TLS；控制端需具备镜像拉取和新集群部署权限。
- 部署和 PR 清理共用 `CYCLOPS_BASE_URL` 及 `CYCLOPS_CI_RUNNER_API_TOKEN`，应配置为负责新集群的控制端及匹配的 token，不能直接把 UAT 访问域名当作控制端地址。
- workflow 中的访问地址仅用于通知，不会修改实际 Ingress。本次配置更新不迁移或清理旧集群资源。
