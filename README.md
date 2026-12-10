# Cyclops

Cyclops 运维管理平台。pnpm + Turborepo monorepo，最初基于 [next-forge](https://github.com/haydenbleasel/next-forge) 搭建。

## 安装部署

准备将 Cyclops 发布到用户 Kubernetes 集群时，请参考 [Cyclops 安装总览](./docs/runbooks/installation.md)。该文档说明组件、各功能的依赖、Prometheus 指标要求、环境变量和装完后的检查，并指向控制端、agent、应用接入各自的安装手册。

没有 Kubernetes 时，可以在一台机器上用 docker compose 部署控制端，见[用 Docker 部署控制端](./docs/runbooks/docker.md)。

## 快速开始

### 环境要求

- Node.js 24+
- [pnpm](https://pnpm.io) 10.x
- [Docker](https://www.docker.com/)（用于本地 Postgres 和 Redis）

### 1. 安装依赖

```bash
pnpm install
```

安装完成后会自动执行 `tools/dev/setup-env.sh`：如果根目录没有 `.env`，
会从 `env.example` 复制一份；随后把根目录 `.env` 软链到各个 workspace
应用目录，方便 Next.js 和其他 app 从自己的工作目录读取同一份环境变量。
Admin 的 npm scripts 会通过 `dotenv/config` 预加载当前工作目录下的 `.env`；
因此本地运行 Admin 时实际读取的是 `apps/admin/.env`，也就是指向根目录
`.env` 的软链接。
随后会执行 `tools/dev/generate-password-rsa-keys.sh`，在本地缺少登录密码
RSA 密钥时生成 `.secrets/password-rsa/` 下的 PEM 文件。

### 2. 启动本地基础服务

```bash
just services-up
```

依赖都在仓库根目录的 `docker-compose.yaml` 里（compose 项目名 `cyclops-dev`）。脚本逐个检查端口：本机已经有服务占着（比如多个项目共用的一套），就直接用本机的，不再起 compose 里的那个；registry 总是用 compose 里的。之后会建好这个 worktree 的库并同步 schema。

| 服务       | 地址                                                        | 用途                         |
| ---------- | ----------------------------------------------------------- | ---------------------------- |
| Postgres   | `postgresql://postgres:123456@localhost:5432/<库名>`         | 数据库                       |
| Redis      | `redis://localhost:6379`                                    | 健康检查、测试桩             |
| EMQX       | `ws://localhost:8083/mqtt`，控制台 http://localhost:18083   | 给 agent 下发指令            |
| Prometheus | http://localhost:9090                                       | 网关写入的指标（remote write） |
| Loki       | http://localhost:3100                                       | 网关写入的日志               |
| registry   | `localhost:5001`                                            | 本地 helm chart 仓库         |

接本机已有的服务时，端口、账号要和上表一致：Postgres 的密码是 `123456`；EMQX 用 JWT 认证，WebSocket 端口要开认证、校验 `sub` 等于用户名、`acl` claim 名为 `acl`，密钥和 `.env` 里的 `MQTT_JWT_SECRET` 相同；Prometheus 要开 `--web.enable-remote-write-receiver`。

**多个 worktree 同时开发**：`just setup` 按 worktree 在 `.env` 末尾写一段配置（`tools/dev/worktree-env.sh`，规则在 `tools/dev/worktree.sh`）。主目录用库 `cyclops`、端口 3000；其他 worktree 用库 `cyclops_<worktree>`、3001～3098 里的一个端口，MQTT topic 前缀、本机 k3s 里的 agent namespace 和集群 id 也各不相同，互不干扰。

### 3. 初始化数据库

`just services-up` 已经建好库并应用了 migrations（以前 db push 出来的库会自动 baseline）。schema 改了以后再执行：

```bash
just db-migrate
```

### 4. 启动开发服务

```bash
pnpm dev
```

该命令通过 Turborepo 启动带有 `dev` 脚本的工作区：

| 应用              | 地址/说明             |
| ----------------- | --------------------- |
| Admin 管理后台    | http://localhost:3000（worktree 用 `.env` 里的 `PORT`） |

也可以单独启动某个应用或辅助服务：

```bash
pnpm --filter admin dev

pnpm db:studio
```

- Prisma Studio 默认地址为 http://localhost:5555

### 5. 声明式部署链路（agent）

应用用仓库里的 `.cyclops/` 声明部署，cyclops 通过 MQTT 把指令下发给目标集群里的 agent（见 [ADR-0002](docs/adr/0002-declarative-deploy-with-agents.md)、[ADR-0003](docs/adr/0003-k8s-only-action-trigger-secrets.md)）。本地用 OrbStack 的 K8s 验证：

```bash
just services-up    # 本地依赖，见上面第 2 步
just dev-web        # 用本地 agent 链路的配置启动 cyclops（这个 worktree 的端口）
just e2e 1          # 登记本地集群并安装 agent
just e2e 2          # 用样例应用验收发布、部署、变量、日志、服务操作
just e2e 3          # 用根目录的 .cyclops/ 把 cyclops 自己部署成 UAT
just e2e 4          # 安全验收：凭证、ACL、应用 token
just e2e 6          # GitHub Action（根目录 action.yml）的脚本，用本地构建的 CLI
 # 旧阶段 7 模式验收已退役；新行为见 docs/runbooks/deploy-simplification.md
```

要点：

- MQTT 用 JWT 认证（[ADR-0008](docs/adr/0008-mqtt-jwt-and-topic-root.md)）：cyclops 用 `MQTT_JWT_SECRET` 给自己签 token；agent 用登记集群时拿到的凭证到 cyclops 换 token，所以要先 `just dev-web`，agent 才连得上。本地的 agent 经 `cyclopsUrl`（chart 的值）找到本 worktree 的 cyclops-web。
- topic 前缀是 `MQTT_TOPIC_ROOT`，每个 worktree 不同，共用一个 broker 也不会串；`CYCLOPS_DEPLOY_ENABLED=false` 时启动不连 broker，界面也不列出登记的集群。
- 验收脚本只在 kube context `orbstack` 上执行，遇到其他 context 会拒绝。
- 在真实集群安装 agent 见 [docs/runbooks/agent.md](docs/runbooks/agent.md)。

## 项目结构

目录、依赖方向、运行时架构和技术栈见 [架构总览](./docs/architecture/overview.md)；文档地图见 [docs/index.md](./docs/index.md)。给 coding agent 的约定在各级 `AGENTS.md`（`CLAUDE.md` 是它的软链）。

## 数据库

### 数据库开发

编辑 `packages/db/prisma/schema.prisma` 后同步 schema：

```bash
pnpm db:migrate
```

常用数据库命令：

| 命令                 | 说明                                       |
| -------------------- | ------------------------------------------ |
| `pnpm db:push`       | 直接执行 `prisma db push`                  |
| `pnpm db:push:force` | 强制重置数据库并同步 Prisma schema         |
| `pnpm db:migrate`    | 执行已提交的 SQL migrations（`migrate-deploy.mjs`，和镜像里同一个；push 出来的旧库自动 baseline） |
| `pnpm db:studio`     | 启动 Prisma Studio                         |

默认数据库地址来自 `DATABASE_URL`，未设置时使用 `postgresql://postgres:123456@localhost:5432/cyclops-local?schema=public`。

本地基础服务通过 `tools/dev/dev-services.sh` 管理：

| 命令                            | 说明                                            |
| ------------------------------- | ----------------------------------------------- |
| `tools/dev/dev-services.sh up`    | 启动 Postgres、Redis、EMQX、OCI registry、Prometheus、Loki |
| `tools/dev/dev-services.sh down`  | 停止本地基础服务                                |
| `tools/dev/dev-services.sh reset` | 停止服务、删除 Docker volumes，并重新启动初始化 |

## 常用命令

日常操作优先用 `just`（`just --list` 看全部）：`just setup`、`just services-up`、`just dev`、`just check`。`just check` 依次跑 biome、typecheck、依赖方向、文档链接和单元测试，改完代码必须通过。底层的 pnpm 脚本如下：

| 命令              | 说明                          |
| ----------------- | ----------------------------- |
| `pnpm dev`        | 启动所有带 `dev` 脚本的工作区 |
| `pnpm build`      | 构建所有应用和包              |
| `pnpm build:ci`   | CI 构建入口                   |
| `pnpm check`      | 代码规范检查                  |
| `pnpm fix`        | 自动修复代码规范问题          |
| `pnpm typecheck`  | 运行 TypeScript 类型检查      |
| `pnpm test`       | 运行单元测试                  |
| `pnpm storybook`  | 启动 UI Storybook             |
| `pnpm analyze`    | 运行分析任务                  |
| `pnpm lint:deps` | 依赖方向检查（dependency-cruiser） |
| `pnpm lint:docs` | 检查 Markdown 相对链接 |

## 环境变量

| 变量                            | 默认值                                                                    | 说明                                                                        |
| ------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `DATABASE_URL`                  | `postgresql://postgres:123456@localhost:5432/cyclops-local?schema=public` | Prisma 数据库连接                                                           |
| `REDIS_URL`                     | `redis://localhost:6379`                                                  | Redis 连接                                                                  |
| `NODE_MONITORING_REFRESH_MS`    | `30000`                                                                   | 节点监控页面自动刷新间隔（毫秒）                                            |
| `STORAGE_MONITORING_REFRESH_MS` | `30000`                                                                   | 存储监控页面自动刷新间隔（毫秒）                                            |
| `MQTT_BROKER_URL`               | `ws://localhost:8083/mqtt`                                                | cyclops 连 EMQX 的地址（和各集群的 agent 通信）                             |
| `MQTT_JWT_SECRET`               | -                                                                         | 签 MQTT JWT 的密钥，和 EMQX 的 JWT 认证一致                                 |
| `STARGATE_ENDPOINT`             | `https://cyclops-uat-auth.36node.com`                                     | Stargate 认证服务端点                                                       |
| `STARGATE_API_KEY`              | `abcdefg`                                                                 | Stargate API Key                                                            |
| `PASSWORD_RSA_PRIVATE_KEY_PATH` | -                                                                         | 登录密码传输私钥文件路径；配置后优先于 `PASSWORD_RSA_PRIVATE_KEY`           |
| `PASSWORD_RSA_PUBLIC_KEY_PATH`  | -                                                                         | 登录密码传输公钥文件路径；配置后优先于 `PASSWORD_RSA_PUBLIC_KEY`            |
| `PASSWORD_RSA_PRIVATE_KEY`      | 示例密钥（公开）                                                          | 登录密码传输私钥；未配置 path 时使用。部署时必须配自己的                    |
| `PASSWORD_RSA_PUBLIC_KEY`       | 由私钥算出                                                                | 登录密码传输公钥；一般不用配                                                |
| `KUBE_NAMESPACE`                | `cyclops`                                                                 | Kubernetes 命名空间，admin 用于 Loki 查询过滤                                |

KUBE_NAMESPACE 在部署时会通过 pod 自动注入。

生产环境请通过部署平台注入真实值。

### 登录密码 RSA 密钥

Admin 登录页会在浏览器侧使用 `PASSWORD_RSA_PUBLIC_KEY` 加密密码，服务端使用
`PASSWORD_RSA_PRIVATE_KEY` 解密。生产环境请生成独立密钥，不要使用开发默认值：

```bash
pnpm password-rsa:generate
```

脚本默认生成到根目录 `.secrets/password-rsa/`，只负责生成 PEM 文件，不会
修改或输出任何 `.env` 配置。密钥已存在时会直接跳过，不会覆盖已有密钥。
根目录 `env.example` 已预置本地推荐路径：

```env
PASSWORD_RSA_PRIVATE_KEY_PATH=../../.secrets/password-rsa/password_rsa_private_key.pem
PASSWORD_RSA_PUBLIC_KEY_PATH=../../.secrets/password-rsa/password_rsa_public_key.pem
```

根目录 `.env` 会通过 `tools/dev/setup-env.sh` 软链到 `apps/*/.env` 和需要的
`packages/*/.env`。因此 Admin 等 workspace app 启动时，会从自己的
工作目录读取同一份环境变量；上面的 `../../.secrets/...` 路径是从这些
workspace 目录回到仓库根目录。
Admin 的 `dev` / `build` / `build:ci` / `start` 脚本会设置
`__NEXT_PROCESSED_ENV=true`，并用 `dotenv/config` 显式加载 `.env`，避免跳过
Next.js 内置 env 处理后丢失服务端变量，同时禁用 Next.js
内置的 env expansion。
禁用 env expansion 可避免配置值里的 `$...` 被当作变量展开。

也可以指定输出目录：

```bash
bash tools/dev/generate-password-rsa-keys.sh ./tmp/password-rsa
```

如果指定了其他输出目录，需要同步调整根目录 `.env` 里的
`PASSWORD_RSA_PRIVATE_KEY_PATH` 和 `PASSWORD_RSA_PUBLIC_KEY_PATH`。

本地开发通过 `postinstall` 自动创建默认 PEM 文件。Docker 和 k8s 等部署环境
不会随镜像携带本地 `.secrets/`，建议在运行时挂载 PEM 文件或直接注入
`PASSWORD_RSA_PRIVATE_KEY` / `PASSWORD_RSA_PUBLIC_KEY`，避免使用开发内置密钥。

k8s 部署时建议把生成的 PEM 文件放入 Secret 并挂载为文件，然后配置：

```env
PASSWORD_RSA_PRIVATE_KEY_PATH=/etc/secrets/password_rsa_private_key.pem
PASSWORD_RSA_PUBLIC_KEY_PATH=/etc/secrets/password_rsa_public_key.pem
```

如果没有配置 path，会 fallback 到 `PASSWORD_RSA_PRIVATE_KEY` /
`PASSWORD_RSA_PUBLIC_KEY`；私钥也没配置时，会使用代码里的示例密钥（仓库里公开的，只能用于本地开发）。公钥不配置时由私钥算出。
用 helm chart 部署时不用管：chart 首次安装时生成私钥，存在 Secret `cyclops-secrets` 里，升级沿用。

## 构建与部署

本地构建：

```bash
pnpm build
```

CI/CD 构建：

```bash
pnpm build:ci
```

项目采用各工作区自己的 Dockerfile 构建镜像：

- `apps/admin/Dockerfile` 构建 Next.js 管理后台，镜像里的 `/app/db` 带着schema engine、SQL migrations 和轻量执行入口（与 `prisma migrate deploy` 使用同一 applyMigrations 接口）
- `apps/gateway/Dockerfile` 构建观测数据网关
- `apps/agent/Dockerfile` 构建集群 agent

CI 构建使用 `build:ci`，其中 Admin 使用 Next.js `compile` 模式，agent、gateway、cli 等使用 `tsup` 打包。

发布的产物（见 [发版手册](docs/runbooks/release.md)）：

- 镜像：Docker Hub 上的 `36node/cyclops-admin`、`36node/cyclops-gateway`、`36node/cyclops-agent`
- helm chart：`oci://registry-1.docker.io/36node/cyclops-chart`（控制端和 agent 各自有开关，见 [ADR-0012](docs/adr/0012-one-chart-with-switches.md)）
- CLI：npm 包 `@36node/cyclops-cli`（`npm i -g @36node/cyclops-cli`，命令是 `cyclops`）

## License

[MIT](LICENSE)

Stargate 认证接入使用 `@36node/stargate-sdk` / `@36node/next-stargate` **0.3.0**。
`CYCLOPS_AUTH_MODE=local` 保留单管理员登录，不请求 Stargate。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `CYCLOPS_ORIGIN` | `http://localhost:3000` | 浏览器访问 Cyclops 的公开 origin，含协议和端口；Stargate 模式的登录/退出校验 Origin |
| `STARGATE_NAMESPACE` | 不设置（null） | Stargate 账户空间，不是 Cyclops 部署命名空间 |
| `CYCLOPS_ADMIN_ACCOUNT_IDS` | 空字符串 | Cyclops 管理员的 Stargate accountId，逗号分隔；其余账号为普通用户 |

从用 db push 的版本（2.0.1 及更早）升级时，和 0_init 一致的库会在部署时自动 baseline，见 [数据库迁移](docs/runbooks/database-migrations.md)。
