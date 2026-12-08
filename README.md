# Cyclops

Cyclops 运维管理平台。pnpm + Turborepo monorepo，最初基于 [next-forge](https://github.com/haydenbleasel/next-forge) 搭建。

## 安装部署

准备将 Cyclops 发布到用户 Kubernetes 集群时，请参考 [Cyclops 安装总览](./docs/runbooks/installation.md)。该文档说明组件、各功能的依赖、Prometheus 指标要求、环境变量和装完后的检查，并指向控制端、agent、应用接入各自的安装手册。

没有 Kubernetes 时，可以在一台机器上用 docker compose 部署控制端，见[用 Docker 部署控制端](./docs/runbooks/docker.md)。

## 快速开始

### 环境要求

- Node.js 22.12+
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
tools/dev/dev-services.sh up
```

该脚本会启动 Postgres、Redis，并等待 Postgres/Redis 就绪。

本地服务连接信息：

| 服务     | 地址                                                                      | 默认用途    |
| -------- | ------------------------------------------------------------------------- | ----------- |
| Postgres | `postgresql://postgres:123456@localhost:5432/cyclops-local?schema=public` | 数据库      |
| Redis    | `redis://localhost:6379`                                                  | 健康检查、测试桩 |

### 3. 初始化数据库

```bash
pnpm db:migrate
```

该命令会通过 `prisma db push` 同步 `packages/db/prisma/schema.prisma`，并生成 Prisma Client。

### 4. 启动开发服务

```bash
pnpm dev
```

该命令通过 Turborepo 启动带有 `dev` 脚本的工作区：

| 应用              | 地址/说明             |
| ----------------- | --------------------- |
| Admin 管理后台    | http://localhost:3000 |

也可以单独启动某个应用或辅助服务：

```bash
pnpm --filter admin dev

pnpm db:studio
```

- Prisma Studio 默认地址为 http://localhost:5555

### 5. 声明式部署链路（agent）

应用用仓库里的 `.cyclops/` 声明部署，cyclops 通过 MQTT 把指令下发给目标集群里的 agent（见 [ADR-0002](docs/adr/0002-declarative-deploy-with-agents.md)、[ADR-0003](docs/adr/0003-k8s-only-action-trigger-secrets.md)）。本地用 OrbStack 的 K8s 验证：

```bash
just services-up    # 也会启动 EMQX 和本地 OCI registry
just dev-web        # 用本地 agent 链路的配置启动 cyclops（端口 3000）
just e2e 1          # 登记本地集群并安装 agent
just e2e 2          # 用样例应用验收发布、部署、变量、日志、服务操作
just e2e 3          # 用根目录的 .cyclops/ 把 cyclops 自己部署成 UAT
just e2e 4          # 安全验收：凭证、ACL、应用 token
just e2e 6          # GitHub Action（根目录 action.yml）的脚本，用本地构建的 CLI
```

要点：

- 本地 EMQX 的认证和授权委托给 cyclops（`/api/mqtt/auth`、`/api/mqtt/acl`），所以要先 `just dev-web`，agent 和其他 MQTT 客户端才连得上。
- cyclops 自己连 EMQX 用 `MQTT_USERNAME` / `MQTT_PASSWORD`；EMQX 回调 cyclops 时带 `MQTT_AUTH_HOOK_TOKEN`；`CYCLOPS_DEPLOY_ENABLED=false` 时启动不连 broker，界面也不列出登记的集群。本地默认值见 `tools/e2e/lib.sh`。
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
| `pnpm db:migrate`    | 同步 Prisma schema（当前等同于 `db push`） |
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
| `MQTT_BROKER_URL`               | `mqtt://localhost:1883`                                                   | cyclops 连 EMQX 的地址（和各集群的 agent 通信）                             |
| `STARGATE_ENDPOINT`             | `https://cyclops-uat-auth.36node.com`                                     | Stargate 认证服务端点                                                       |
| `STARGATE_API_KEY`              | `abcdefg`                                                                 | Stargate API Key                                                            |
| `STARGATE_JWT_SECRET`           | `abcdefg`                                                                 | Stargate JWT 签名密钥                                                       |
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

- `apps/admin/Dockerfile` 构建 Next.js 管理后台，镜像里的 `/app/db` 带着同步数据库 schema 的脚本（`packages/db/schema-push.mjs`）和 Prisma 的 schema engine
- `apps/gateway/Dockerfile` 构建观测数据网关
- `apps/agent/Dockerfile` 构建集群 agent

CI 构建使用 `build:ci`，其中 Admin 使用 Next.js `compile` 模式，agent、gateway、cli 等使用 `tsup` 打包。

发布的产物（见 [发版手册](docs/runbooks/release.md)）：

- 镜像：Docker Hub 上的 `36node/cyclops-admin`、`36node/cyclops-gateway`、`36node/cyclops-agent`
- helm chart：`oci://registry-1.docker.io/36node/cyclops-chart`、`oci://registry-1.docker.io/36node/cyclops-agent-chart`
- CLI：npm 包 `@36node/cyclops-cli`（`npm i -g @36node/cyclops-cli`，命令是 `cyclops`）

## License

[MIT](LICENSE)
