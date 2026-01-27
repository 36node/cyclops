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

- Node.js 18+
- [pnpm](https://pnpm.io) 10.x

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