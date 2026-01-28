# Haivivi Next

基于 [next-forge](https://github.com/haydenbleasel/next-forge) 构建的 Monorepo 项目。

## 项目结构

```
.
├── apps/
│   ├── admin/          # 管理后台应用
│   └── www/            # 营销网站（支持国际化）
├── packages/
│   ├── database/       # 数据库（Prisma ORM）
│   ├── design/         # UI 组件库（shadcn/ui + Storybook）
│   ├── i18n/           # 国际化工具
│   ├── next-config/    # Next.js 共享配置
│   ├── seo/            # SEO 元数据与 JSON-LD
│   └── typescript-config/  # TypeScript 共享配置
└── turbo/
    └── generators/     # Turborepo 代码生成器
```

## 技术栈

- **框架**: Next.js 15 (App Router)
- **包管理**: pnpm + Turborepo
- **UI**: Tailwind CSS + shadcn/ui
- **数据库**: Prisma
- **国际化**: 支持中文、英文、德语、法语、西班牙语、葡萄牙语

## 快速开始

### 环境要求

- Node.js 22+
- [pnpm](https://pnpm.io) 10.x
- [Docker](https://www.docker.com/)（用于本地数据库）

### 启动本地数据库等服务

项目使用 Docker Compose 管理依赖的服务，包括 PostgreSQL 数据库等。

```bash
# 启动数据库
docker compose up -d

# 查看数据库状态
docker compose ps

# 停止数据库
docker compose down
```

Postgresql 数据库连接信息：

| 参数 | 值 |
|------|------|
| Host | localhost |
| Port | 5432 |
| Database | haivivi |
| User | postgres |
| Password | 123456 |

### 安装依赖

```bash
pnpm install
```

### 开发

```bash
# 启动所有应用
pnpm dev

# 启动数据库管理界面
pnpm db:studio

# 启动 Storybook
pnpm storybook
```

### 构建

```bash
pnpm build
```

### 代码检查

```bash
# 检查代码规范
pnpm check

# 自动修复
pnpm fix

# 运行测试
pnpm test
```

## 常用命令

| 命令 | 说明 |
|------|------|
| `pnpm dev` | 启动开发服务器 |
| `pnpm build` | 构建所有应用 |
| `pnpm check` | 代码规范检查 |
| `pnpm fix` | 自动修复代码规范 |
| `pnpm test` | 运行测试 |
| `pnpm db:studio` | 启动 Prisma Studio |
| `pnpm storybook` | 启动 Storybook |
| `pnpm translate` | 翻译国际化文件 |
| `pnpm bump-deps` | 更新依赖版本 |
| `pnpm bump-ui` | 更新 shadcn/ui 组件 |
| `pnpm clean` | 清理 node_modules |

## 首次初始化

首次克隆项目后，需要执行以下步骤：

### 1. 安装依赖

```bash
pnpm install
```

安装完成后会提示一些构建脚本被忽略，这是正常的，因为项目已在 `package.json` 中配置了 `onlyBuiltDependencies`：

```json
{
  "pnpm": {
    "onlyBuiltDependencies": [
      "@prisma/engines",
      "bufferutil",
      "core-js-pure",
      "esbuild",
      "prisma",
      "sharp"
    ]
  }
}
```

### 2. 启动本地数据库

项目使用 Docker 运行 PostgreSQL：

```bash
docker-compose up -d
```

数据库连接信息：
- 主机：`localhost`
- 端口：`5432`
- 用户名：`postgres`
- 密码：`123456`
- 数据库名：`cyclops`

### 3. 配置环境变量

复制示例环境变量文件：

```bash
cp apps/admin/.env.local.xx apps/admin/.env.local
cp apps/www/.env.local.xx apps/www/.env.local
```

> **注意**：`.env.local` 被 `.gitignore` 忽略，不会提交到仓库。

### 4. 生成 Prisma 客户端

构建前必须先生成 Prisma 客户端代码：

```bash
pnpm -C packages/database prisma generate
```

或者直接运行完整构建（会自动生成）：

```bash
pnpm build
```

## 开发与构建命令

### 命令说明

| 命令 | 说明 | 需要 `.env.local` |
|------|------|-------------------|
| `pnpm dev` | 启动开发服务器（热更新） | ✅ 需要 |
| `pnpm build` | 生产构建（完整模式） | ✅ 需要 |
| `pnpm build:ci` | 生产构建（仅编译模式，CI 专用） | ❌ 不需要 |

### 使用场景

**`pnpm dev`** — 日常开发（最常用）
- 启动开发服务器，支持热更新
- 需要配置 `.env.local` 环境变量
- 访问 http://localhost:3000 (admin) 或 http://localhost:3001 (www)

**`pnpm build`** — 本地生产构建
- 执行完整的 `next build`，包括静态页面生成
- 需要完整的环境变量配置
- 用于本地测试生产构建

**`pnpm build:ci`** — CI/CD 专用构建
- 使用 `--experimental-build-mode compile` 仅编译代码
- 不需要环境变量，适合 CI 环境
- 生成 standalone 产物用于 Docker 镜像打包

### 为什么 CI 使用 `build:ci`？

项目采用 Next.js standalone 部署模式：

```
CI 构建 (build:ci)  →  Docker 镜像  →  K8s Pod 运行时注入环境变量
```

- **CI 环境**没有 `.env.local`，所以使用 `compile` 模式跳过静态页面生成
- **K8s 运行时**通过 ConfigMap/Secrets 注入环境变量，页面动态渲染（SSR）
- 这是 Next.js 推荐的 CI/CD 最佳实践

