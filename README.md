# Cyclops

基于 [next-forge](https://github.com/haydenbleasel/next-forge) 构建的 pnpm + Turborepo Monorepo 项目。

## 快速开始

### 环境要求

- Node.js 22+
- [pnpm](https://pnpm.io) 10.x
- [Docker](https://www.docker.com/)（用于本地 MongoDB 和 Redis）

### 1. 安装依赖

```bash
pnpm install
```

### 2. 启动本地基础服务

```bash
docker compose up -d
```

本地服务连接信息：

| 服务 | 地址 | 默认用途 |
| --- | --- | --- |
| MongoDB | `mongodb://localhost:27017/cyclops-local?directConnection=true` | 数据库 |
| Redis | `redis://localhost:6379` | BullMQ 队列 |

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

| 应用 | 地址/说明 |
| --- | --- |
| Admin 管理后台 | http://localhost:3000 |
| Runner 任务执行器 | BullMQ worker |

也可以单独启动某个应用或辅助服务：

```bash
pnpm --filter admin dev
pnpm --filter runner dev
pnpm mq:board
pnpm db:studio
```

- Prisma Studio 默认地址为 http://localhost:5555
- Bull Board 默认地址为 http://localhost:5566

## 项目结构

```text
.
├── apps/
│   ├── admin/              # 管理后台应用（Next.js App Router，端口 3000）
│   └── runner/             # 异步任务执行器（BullMQ worker）
├── packages/
│   ├── db/                 # Prisma schema、Prisma Client 和数据库入口
│   ├── lib/                # 通用工具函数
│   ├── mq/                 # BullMQ 队列封装和 Bull Board
│   ├── next-config/        # Next.js 共享配置
│   ├── services/           # 业务服务层、认证封装和 Cyclops 服务出口
│   ├── typescript-config/  # TypeScript 共享配置
│   └── ui/                 # UI 组件库（shadcn/ui + Storybook）
├── docker-compose.yaml     # 本地 MongoDB + Redis
├── pnpm-workspace.yaml     # pnpm workspace 配置
└── turbo.json              # Turborepo task pipeline
```

## 架构概览

```text
┌─────────────────┐       ┌─────────────────┐
│   apps/admin    │       │   apps/runner   │
│   Next.js 16    │       │   MQ worker     │
└────────┬────────┘       └────────┬────────┘
         │                         │
         ▼                         ▼
┌───────────────────────────────────────────┐
│             packages/services             │
│  auth/*、cyclops/db、cyclops/mq 等业务出口 │
└───────────────┬─────────────────┬─────────┘
                │                 │
                ▼                 ▼
        ┌──────────────┐   ┌──────────────┐
        │ packages/db  │   │ packages/mq  │
        │ Prisma       │   │ BullMQ       │
        └──────┬───────┘   └──────┬───────┘
               ▼                  ▼
        ┌──────────────┐   ┌──────────────┐
        │   MongoDB    │   │    Redis     │
        └──────────────┘   └──────────────┘
```

**关键设计原则：**

- 上层应用通过 `@repo/services` 复用认证、数据库和队列能力
- `@repo/db` 和 `@repo/mq` 作为底层基础设施包，不直接暴露给前端页面使用
- Runner 通过 `@repo/services/cyclops` 创建 worker，消费 Redis 中的 BullMQ 任务
- 当前没有独立的内部 API 服务，服务层在工作区内直接复用

## 技术栈

- **框架**: Next.js 16 (App Router)、React 19
- **包管理与构建**: pnpm 10、Turborepo、tsup
- **UI**: Tailwind CSS 4、shadcn/ui、Radix UI、Storybook
- **数据库**: MongoDB 8、Prisma 6
- **任务队列**: Redis 7、BullMQ、Bull Board
- **质量工具**: TypeScript、Ultracite、Vitest、Playwright

## 数据库与队列

### 数据库开发

编辑 `packages/db/prisma/schema.prisma` 后同步 schema：

```bash
pnpm db:migrate
```

常用数据库命令：

| 命令 | 说明 |
| --- | --- |
| `pnpm db:push` | 直接执行 `prisma db push` |
| `pnpm db:push:force` | 强制重置数据库并同步 Prisma schema |
| `pnpm db:migrate` | 同步 Prisma schema（当前等同于 `db push`） |
| `pnpm db:studio` | 启动 Prisma Studio |

默认数据库地址来自 `DATABASE_URL`，未设置时使用 `mongodb://localhost:27017/cyclops-local?directConnection=true`。

### 队列开发

`packages/mq` 封装 BullMQ 队列能力，默认使用：

- `REDIS_URL=redis://localhost:6379`
- `BULL_QUEUE_NAME=cyclops`
- `PORT=5566`（Bull Board）

启动 Bull Board：

```bash
pnpm mq:board
```

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `pnpm dev` | 启动所有带 `dev` 脚本的工作区 |
| `pnpm build` | 构建所有应用和包 |
| `pnpm build:ci` | CI 构建入口 |
| `pnpm check` | 代码规范检查 |
| `pnpm fix` | 自动修复代码规范问题 |
| `pnpm typecheck` | 运行 TypeScript 类型检查 |
| `pnpm test` | 运行单元测试 |
| `pnpm test:e2e` | 运行 Admin E2E 测试 |
| `pnpm test:report` | 查看 Playwright 测试报告 |
| `pnpm storybook` | 启动 UI Storybook |
| `pnpm analyze` | 运行分析任务 |
| `pnpm boundaries` | 运行工作区边界检查 |

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `DATABASE_URL` | `mongodb://localhost:27017/cyclops-local?directConnection=true` | Prisma 数据库连接 |
| `REDIS_URL` | `redis://localhost:6379` | BullMQ Redis 连接 |
| `BULL_QUEUE_NAME` | `cyclops` | BullMQ 队列名称 |
| `BULL_BOARD_BASE_PATH` | 空字符串 | Bull Board 挂载路径 |
| `BULL_BOARD_READ_ONLY_MODE` | `false` | Bull Board 是否只读 |
| `STARTGATE_ENDPOINT` | `https://auth.cyclops-uat.36node.com` | Stargate 认证服务端点 |
| `STARTGATE_API_KEY` | `abcdefg` | Stargate API Key |
| `STARGATE_JWT_SECRET` | `abcdefg` | Stargate JWT 签名密钥 |

生产环境请通过部署平台注入真实值。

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
- `packages/db/Dockerfile` 可用于运行 Prisma Studio
- `packages/mq/Dockerfile` 可用于运行 Bull Board

CI 构建使用 `build:ci`，其中 Admin 使用 Next.js `compile` 模式，Runner 使用 `tsup` 打包。

## License

Private
