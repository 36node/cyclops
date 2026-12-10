# CI/CD Workflows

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

- **快速**：充分利用 Turbo 远程缓存；同一提交重跑时镜像已在 Harbor 上，直接跳过构建
- **可追溯**：chart 和三个镜像用同一个版本号 `x.y.z-sha-<提交短 SHA>`，从版本号就能看出是哪个提交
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
│  │ pnpm db:migrate（migrate-deploy.mjs）                   ││
│  │          ↓                                              ││
│  │ Biome + typecheck + lint:deps + lint:docs + agent 配置  ││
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
│  │ Checkout → 版本号 x.y.z-sha-<提交短 SHA>                ││
│  │          ↓                                              ││
│  │ Harbor 已有这个版本的镜像 → 跳过                        ││
│  │          ↓ 没有的                                       ││
│  │ pnpm install → turbo build:ci → bake 并推送             ││
│  └─────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────┘
                              ↓
┌─────────────────────────────────────────────────────────────┐
│  deploy job                                                 │
│  ┌─────────────────────────────────────────────────────────┐│
│  │ action.yml（根目录）：发布 .cyclops/ → 部署 → 等结果    ││
│  │ 未设置 CYCLOPS_DEPLOY_ENV 时跳过                        ││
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

应用 SQL migrations（`pnpm db:migrate`，执行镜像里同一个 `migrate-deploy.mjs`）、和官方 CLI 对照验证空库迁移、旧库自动 baseline 与数据保留、漂移拒绝（`tools/ci/check-migrations.mjs`）、代码检查、类型检查、依赖方向、文档链接、agent 配置是否同步（`tools/ai/sync.sh` 之后不能有差异）和单元测试。PR 上类型检查和单元测试只跑受影响的包（见[关键设计决策 8](#8-pr-上-typecheck--test-只跑受影响的包)）。

**Postgres Service**：Job 中启动 Postgres 16 容器，供数据库迁移和测试使用。

**Redis Service**：Job 中启动 Redis 7 容器，供服务测试使用。

#### docker

构建并推送 Docker 镜像，与 `test` job 并行运行。

构建的镜像是 `admin`、`agent`、`gateway`，推到内部 Harbor，只给 PR 预览和 UAT 用；正式发版的镜像由 Release workflow 推到 Docker Hub（见[发版](./release.md)）。

**版本号**：每次运行算一个 `{infra/helm/cyclops/Chart.yaml 的 version}-sha-{提交短 SHA}`（PR 取 head 提交），三个镜像和 deploy 作业打的 chart 共用（见[关键设计决策 3](#3-统一的构建版本号)）。

**已存在就跳过**：先用 `docker buildx imagetools inspect` 查 Harbor 上有没有这个版本的镜像。有的（同一提交重跑）不构建、不覆盖；没有的才 `pnpm turbo build:ci` 并用 Docker Buildx Bake（`docker-bake.hcl`）构建推送。查询报的不是 `not found`（鉴权、网络）时作业失败，不当作没有。三个都有时连依赖安装和 turbo 构建也跳过。

#### deploy

用 cyclops 部署 cyclops 自己（[ADR-0002](../adr/0002-declarative-deploy-with-agents.md)），通过本仓库根目录的 action（`action.yml`）（用法见[给应用接入 cyclops](./onboard-app.md)）：

1. **解析部署名**：PR → `pr-<number>`，main → `uat`，其他分支 → 分支名（转成小写字母、数字和 `-`）。
2. **检查是否部署**：UAT 要求 `CYCLOPS_DEPLOY_UAT=true` 且设置 `CYCLOPS_UAT_CLUSTER`；PR 预览要求设置 `CYCLOPS_DEPLOY_ENV`，两者独立。
3. **发布并部署**：UAT 把 `infra/helm/cyclops` 打包成这次的构建版本（version 和 appVersion 都是它）推到 Harbor，用 `infra/uat/values.yaml` 调用 `apply`，更新控制端应用列表中的 `cyclops-uat/cyclops-uat`。PR 把 `.cyclops/` 发布成同一个构建版本，release 和 namespace 都是 `cyclops-pr-<number>`。两条路都不单独传镜像 tag：chart 的镜像默认 tag 是 appVersion，所以换 chart 版本（包括在控制端回滚）镜像跟着换。CLI 用这次的代码现场构建，通过 action 的 `cli-path` 调用。

共同配置为 `CYCLOPS_BASE_URL` 和 Harbor 账号。UAT 使用限定命名空间的个人令牌 `CYCLOPS_UAT_TOKEN`；PR 使用应用令牌 `CYCLOPS_DEPLOY_TOKEN`。UAT 集群、agent、示例和回退流程见 [UAT 手册](./uat.md)。

PR 关闭时，`pr-clean.yml` 用同一个 action 卸载 `pr-<number>`（从没部署过不算失败）。它同样先用检出的代码构建 CLI，再经 `cli-path` 调用。

action 的脚本（`tools/deploy-action/run.sh`）在本机用 `just e2e 6` 验收。

---

## 本地开发

### 数据库初始化

```bash
# 把 Prisma schema 同步到本地库（prisma db push，没有 migration 文件）
just db-migrate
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

schema 同步和测试用 Postgres service container，Redis service container 供服务测试使用。

### 2. 使用 Turbo 加速构建产物

不使用 paths-filter，直接依赖 Turbo 的依赖图分析和缓存机制生成应用构建产物：

- Turbo 会根据文件内容哈希判断是否需要重新执行 package build
- 缓存命中时秒级完成
- 逻辑简单，维护成本低

### 3. 统一的构建版本号

chart 和三个镜像用同一个版本号，部署只选 chart 版本：

| 类型 | 写法 | 来源 |
| --- | --- | --- |
| 正式 | `0.5.0` | 发版，推 Docker Hub |
| 构建 | `0.5.0-sha-0123456` | main 和 PR 的每次 CI，推内部 Harbor |

- 前缀是该提交 `Chart.yaml` 的 `version`（Release Please 维护的已发布版本），所以带 `sha` 的版本内容比同号的正式版本新。按 semver 它排在正式版本之前，不能拿它比先后；控制端把它归为“构建”，不显示“最新”“落后”。
- 写成 `-sha-`，不写 `-sha.<SHA>` 或 `-<SHA>`：短 SHA 全是数字且以 0 开头时 Helm 会拒绝后两种。
- 镜像另有一个会被覆盖的 `main` 标签，指向 main 的最新构建，部署不依赖它。

### 4. 同一版本已存在就跳过

版本号由提交决定，同一提交重跑得到同一个版本。镜像已在 Harbor 上就跳过，不重新构建、不覆盖；chart 和控制端里的版本记录按同一版本覆盖写入，内容相同。

以前按镜像输入的指纹（`input-<sha256>`）判断要不要重建。去掉的原因：指纹和提交对不上，Harbor 里堆满没法按规则清理的标签；而 cache miss 时一次 bake 只要半分钟左右，跨提交重建的代价不大。

构建摘要中的状态含义：

- `reused`：Harbor 上已有这个版本，跳过。
- `built`：执行 Docker Buildx Bake 构建并推送。

### 5. Docker Buildx Bake 统一构建配置

使用 `docker-bake.hcl` 配置文件构建镜像（default 组：admin、agent、gateway；CI 和发版共用）：

- 需要构建的目标由 Bake 统一调度
- 统一配置管理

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

runner（Actions Runner Controller）和缓存服务由维护团队的基础设施仓库管理，不在本仓库。

---

## 需要配置的 Secrets 和变量

| Secret | 说明 |
| --- | --- |
| `HARBOR_USERNAME` | `harbor.36node.com` 账号，需要 `cyclops` 项目的推送权限（`ci.yml` 推 PR 和预发的镜像、chart） |
| `HARBOR_PASSWORD` | `harbor.36node.com` 密码或 robot token |
| `DOCKERHUB_USERNAME` | Docker Hub 账号，需要 `36node` 组织的推送权限（`release.yml` 推正式发版的镜像和 chart） |
| `DOCKERHUB_TOKEN` | Docker Hub access token（Read & Write） |
| `CYCLOPS_BASE_URL` | 负责 PR / UAT 部署的 Cyclops 控制端地址 |
| `CYCLOPS_UAT_TOKEN` | 部署 UAT 用的个人令牌，要能用 `<UAT 集群>/cyclops-uat`（管理员的令牌能用全部命名空间） |
| `CYCLOPS_DEPLOY_TOKEN` | PR 预览的应用 `cyclops` 的部署 token，签发时勾选目标集群（见[控制端手册](./control-plane.md)第 3 节） |
| `FEISHU_APP_ID` | 飞书应用 App ID |
| `FEISHU_APP_SECRET` | 飞书应用 App Secret |
| `FEISHU_CHAT_ID` | 飞书群聊 ID |

| 仓库变量 | 说明 |
| --- | --- |
| `CYCLOPS_DEPLOY_ENV` | PR 预览的目标集群 id。不设置时 PR 部署和清理跳过 |
| `CYCLOPS_UAT_CLUSTER` | UAT 的目标集群 id |
| `CYCLOPS_DEPLOY_UAT` | `true` 时 main 才部署 `uat` |

Turbo 缓存相关配置（`TURBO_API`、`TURBO_TOKEN`、`TURBO_TEAM`）在 runner pod 里预设，不用配在 GitHub Secrets 里。

### 配置 Secrets

`tools/ci/setup-github.sh` 内置了上面 Secret 表的清单，逐个设置到 GitHub（仓库变量要另外在 GitHub 上设）。每个值依次从同名环境变量、`.github/.secrets`（gitignore，每行 `KEY=VALUE`）、交互输入（不回显）中取；直接回车表示跳过、保留现有值。默认不删除 GitHub 上的其他 secret。

```bash
tools/ci/setup-github.sh --check   # 查看哪些已配置、哪些缺失，不做修改
tools/ci/setup-github.sh           # 逐个设置
tools/ci/setup-github.sh --prune   # 设置后逐个确认删除清单外的 secret
```

新增或删掉 workflow 里的 `secrets.*` 时，同步改脚本里的 `SECRETS` 清单和上表。

---

## 镜像产物

CI 的镜像都推到内部的 `harbor.36node.com/cyclops/`，构建的是 `admin`、`agent`、`gateway`，只给 PR 预览和 UAT 用。每个镜像有这些标签：

- `x.y.z-sha-<提交短 SHA>`：构建版本，部署用它（UAT 的 chart 在同一个项目的 `charts/cyclops-chart`，版本号相同）
- `main`：main 的最新构建，会被覆盖

正式发版的镜像不在这里，在 Docker Hub（见[发版](./release.md)）。

---

## 部署地址

main 部署应用 `cyclops-uat` 到 `cyclops-uat` namespace；PR 的 release 和 namespace 都是 `cyclops-pr-<number>`。界面地址是 `https://cyclops-<部署名>.36node.com`（如 `https://cyclops-uat.36node.com`、`https://cyclops-pr-12.36node.com`），由 deploy job 经 `ingress.webHost` 传给 chart，通知里也用它。

## 运行环境

- CI、PR 清理和飞书话题都跑在 self-hosted runner `arc-runners-36node`，它提供 Docker（dind）和 Turbo 缓存环境；Release workflow（Release Please、发版镜像、npm）全部用 `ubuntu-latest`。
- 部署和 PR 清理共用 `CYCLOPS_BASE_URL`；UAT 使用 `CYCLOPS_UAT_TOKEN`，PR 部署和清理使用 `CYCLOPS_DEPLOY_TOKEN`。`CYCLOPS_BASE_URL` 是下发指令的控制端，不是 UAT 的访问地址：UAT 和 PR 预览是这个控制端的部署目标（见[控制端手册](./control-plane.md)）。
- 目标集群要装好 agent 并在控制端显示在线（见 [agent 手册](./agent.md)）。
