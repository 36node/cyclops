# Cyclops

基于 [next-forge](https://github.com/haydenbleasel/next-forge) 构建的 pnpm + Turborepo Monorepo 项目。

## 安装部署

准备将 Cyclops 发布到用户 Kubernetes 集群时，请参考 [Cyclops 安装部署指南](./docs/installation.md)。该文档按功能说明外部依赖、Prometheus 指标要求、运行时组件和部署验证步骤。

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
会从 `.env.example` 复制一份；随后把根目录 `.env` 软链到各个 workspace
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

该脚本会启动 Postgres、Redis 和 Bull Board，并等待 Postgres/Redis 就绪。

本地服务连接信息：

| 服务     | 地址                                                                      | 默认用途    |
| -------- | ------------------------------------------------------------------------- | ----------- |
| Postgres | `postgresql://postgres:123456@localhost:5432/cyclops-local?schema=public` | 数据库      |
| Redis    | `redis://localhost:6379`                                                  | BullMQ 队列 |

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
| Runner 任务执行器 | BullMQ worker         |

也可以单独启动某个应用或辅助服务：

| 应用                        | 地址/说明                             |
| --------------------------- | ------------------------------------- |
| mqtt-subscriber MQTT 订阅器 | 订阅 MQTT topic 并将消息写入 Loki     |
| mqtt-producer MQTT 生产者   | 按固定间隔向 MQTT Broker 发布心跳消息 |

```bash
pnpm --filter admin dev
pnpm --filter runner dev

# mqtt-subscriber 和 mqtt-producer 只能单独启动
pnpm --filter mqtt-subscriber dev
pnpm --filter mqtt-producer dev

pnpm db:studio
```

- Prisma Studio 默认地址为 http://localhost:5555
- Bull Board 默认地址为 http://localhost:5566

## 项目结构

```text
.
├── apps/
│   ├── admin/              # 管理后台应用（Next.js App Router，端口 3000）
│   ├── runner/             # 异步任务执行器（BullMQ worker）
│   ├── mqtt-subscriber/    # MQTT 订阅器，将消息采集写入 Loki
│   └── mqtt-producer/      # MQTT 生产者，按固定间隔发布心跳消息
├── packages/
│   ├── config/             # 环境变量（@repo/config）
│   ├── db/                 # Prisma schema、Prisma Client 和数据库入口
│   ├── redis/              # 共享 ioredis 客户端
│   ├── queue/              # BullMQ 队列封装
│   ├── prometheus/ loki/ kubernetes/ ceph/ mqtt/  # 外部系统 client
│   ├── lib/                # 通用工具函数
│   ├── next-config/        # Next.js 共享配置
│   ├── typescript-config/  # TypeScript 共享配置
│   └── ui/                 # UI 组件库（shadcn/ui + Storybook）
├── services/               # @repo/services 业务层：认证、应用、监控、容器仓库等
├── infra/                  # docker compose（本地依赖、aio）、k8s RBAC
├── tools/                  # 仓库脚本：dev、ci、codegen、guild
├── pnpm-workspace.yaml     # pnpm workspace 配置
└── turbo.json              # Turborepo task pipeline
```

## 架构概览

```text
┌──────────────┐  ┌──────────────┐  ┌──────────────────┐  ┌──────────────────┐
│  apps/admin  │  │ apps/runner  │  │     apps/mqtt-   │  │     apps/mqtt-   │
│  Next.js 16  │  │  MQ worker   │  │     subscriber   │  │     producer     │
└──────┬───────┘  └──────┬───────┘  └────────┬─────────┘  └────────┬─────────┘
       │                 │                   │                     │
       ▼                 ▼                   ▼                     ▼
┌─────────────────────────────────┐  ┌───────────────┐     ┌───────────────────┐
│            services/            │  │ packages/loki │     │   packages/mqtt   │
│ auth/*、cyclops/db、mq 等出口     │  │   Loki Push   │     │   MQTT Broker     │
└──────────┬──────────────┬───────┘  └──────┬────────┘     └───────────────────┘
           │              │                 │
           ▼              ▼                 ▼
   ┌──────────────┐ ┌──────────────┐ ┌──────────────┐
   │ packages/db  │ │packages/queue│ │     Loki     │
   │ Prisma       │ │ BullMQ       │ └──────────────┘
   └──────┬───────┘ └──────┬───────┘
          ▼                ▼
   ┌──────────────┐ ┌──────────────┐
   │  Postgres    │ │    Redis     │
   └──────────────┘ └──────────────┘
```

**关键设计原则：**

- 上层应用通过 `@repo/services` 复用认证、数据库和队列能力
- `@repo/db`、`@repo/queue` 和 `@repo/redis` 作为底层基础设施包，不直接暴露给前端页面使用
- Runner 通过 `@repo/services/cyclops` 创建 worker，消费 Redis 中的 BullMQ 任务
- mqtt-subscriber 和 mqtt-producer 通过 `@repo/mqtt` 执行mqtt的推送和订阅操作，其中mqtt-subscriber会将消息通过`@repo/loki`写入loki服务
- 当前没有独立的内部 API 服务，服务层在工作区内直接复用

## 技术栈

- **框架**: Next.js 16 (App Router)、React 19
- **包管理与构建**: pnpm 10、Turborepo、tsup
- **UI**: Tailwind CSS 4、shadcn/ui、Radix UI、Storybook
- **数据库**: Postgres、Prisma 7
- **任务队列**: Redis 7、BullMQ、Bull Board
- **质量工具**: TypeScript、Ultracite、Vitest

## 数据库与队列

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
| `tools/dev/dev-services.sh up`    | 启动 Postgres、Redis 和 Bull Board              |
| `tools/dev/dev-services.sh down`  | 停止本地基础服务                                |
| `tools/dev/dev-services.sh reset` | 停止服务、删除 Docker volumes，并重新启动初始化 |

### 队列开发

`packages/queue` 封装 BullMQ 队列能力，默认使用：

- `REDIS_URL=redis://localhost:6379`
- `BULL_QUEUE_NAME=cyclops`

## 常用命令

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

## 环境变量

| 变量                            | 默认值                                                                    | 说明                                                                        |
| ------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `DATABASE_URL`                  | `postgresql://postgres:123456@localhost:5432/cyclops-local?schema=public` | Prisma 数据库连接                                                           |
| `REDIS_URL`                     | `redis://localhost:6379`                                                  | BullMQ Redis 连接                                                           |
| `BULL_QUEUE_NAME`               | `cyclops`                                                                 | BullMQ 队列名称                                                             |
| `NODE_MONITORING_REFRESH_MS`    | `30000`                                                                   | 节点监控页面自动刷新间隔（毫秒）                                            |
| `STORAGE_MONITORING_REFRESH_MS` | `30000`                                                                   | 存储监控页面自动刷新间隔（毫秒）                                            |
| `MQTT_BROKER_URL`               | `mqtt://localhost:1883`                                                   | MQTT Broker 连接地址（subscriber / producer 共用）                          |
| `MQTT_TOPICS`                   | -                                                                         | 以 `;` 分隔的订阅模式列表，仅 subscriber 必填；admin 改用消息流配置文件     |
| `CYCLOPS_MESSAGE_STREAM_CONFIG_PATH` | `data/message-stream.config.json`                                    | 消息详情独立配置文件路径；admin 消息流列表/详情均以此为准                    |
| `MQTT_TOPIC`                    | `cyclops-test/heartbeat/<ns>/<svc>/<inst>`                                | producer 发布的目标 topic                                                   |
| `STARGATE_ENDPOINT`             | `https://auth.cyclops-uat.36node.com`                                     | Stargate 认证服务端点                                                       |
| `STARGATE_API_KEY`              | `abcdefg`                                                                 | Stargate API Key                                                            |
| `STARGATE_JWT_SECRET`           | `abcdefg`                                                                 | Stargate JWT 签名密钥                                                       |
| `PASSWORD_RSA_PRIVATE_KEY_PATH` | -                                                                         | 登录密码传输私钥文件路径；配置后优先于 `PASSWORD_RSA_PRIVATE_KEY`           |
| `PASSWORD_RSA_PUBLIC_KEY_PATH`  | -                                                                         | 登录密码传输公钥文件路径；配置后优先于 `PASSWORD_RSA_PUBLIC_KEY`            |
| `PASSWORD_RSA_PRIVATE_KEY`      | 开发内置密钥                                                              | 登录密码传输私钥；未配置 path 时使用                                        |
| `PASSWORD_RSA_PUBLIC_KEY`       | 开发内置密钥                                                              | 登录密码传输公钥；未配置 path 时使用                                        |
| `KUBE_NAMESPACE`                | `cyclops`                                                                 | Kubernetes 命名空间，subscriber / producer / admin 用于 Loki 标签与查询过滤 |
| `KUBE_SERVICE`                  | 各应用名                                                                  | Kubernetes 服务名，写入 Loki stream label `app`                             |
| `KUBE_INSTANCE`                 | `instance-1`                                                              | producer 实例标识，写入发布消息的 `producer.instance` 字段                  |

KUBE_NAMESPACE、KUBE_SERVICE、KUBE_INSTANCE在部署时会通过pod自动注入。

生产环境请通过部署平台注入真实值。

### 登录密码 RSA 密钥

Admin 登录页会在浏览器侧使用 `PASSWORD_RSA_PUBLIC_KEY` 加密密码，服务端使用
`PASSWORD_RSA_PRIVATE_KEY` 解密。生产环境请生成独立密钥，不要使用开发默认值：

```bash
pnpm password-rsa:generate
```

脚本默认生成到根目录 `.secrets/password-rsa/`，只负责生成 PEM 文件，不会
修改或输出任何 `.env` 配置。密钥已存在时会直接跳过，不会覆盖已有密钥。
根目录 `.env.example` 已预置本地推荐路径：

```env
PASSWORD_RSA_PRIVATE_KEY_PATH=../../.secrets/password-rsa/password_rsa_private_key.pem
PASSWORD_RSA_PUBLIC_KEY_PATH=../../.secrets/password-rsa/password_rsa_public_key.pem
```

根目录 `.env` 会通过 `tools/dev/setup-env.sh` 软链到 `apps/*/.env` 和需要的
`packages/*/.env`。因此 Admin、Runner、mqtt-subscriber、mqtt-producer 等 workspace app 启动时，会从自己的
工作目录读取同一份环境变量；上面的 `../../.secrets/...` 路径是从这些
workspace 目录回到仓库根目录。
Admin 的 `dev` / `build` / `build:ci` / `start` 脚本会设置
`__NEXT_PROCESSED_ENV=true`，并用 `dotenv/config` 显式加载 `.env`，避免跳过
Next.js 内置 env 处理后丢失 `HARBOR_USERNAME` 等服务端变量，同时禁用 Next.js
内置的 env expansion。
`HARBOR_USERNAME` 支持普通账号和 robot 账号，配置值不能为空。
禁用 env expansion 可避免 robot 用户名中的 `$...` 被当作变量展开。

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
`PASSWORD_RSA_PUBLIC_KEY`；这两个变量也没配置时，会使用代码里的开发密钥。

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

- `apps/admin/Dockerfile` 构建 Next.js 管理后台
- `apps/runner/Dockerfile` 构建 Node.js worker
- `apps/mqtt-subscriber/Dockerfile` 构建 MQTT 订阅器
- `apps/mqtt-producer/Dockerfile` 构建 MQTT 生产者
- `packages/db/Dockerfile` 可用于运行 Prisma Studio

CI 构建使用 `build:ci`，其中 Admin 使用 Next.js `compile` 模式，Runner、mqtt-subscriber、mqtt-producer 等使用 `tsup` 打包。

## License

Private
