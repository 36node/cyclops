# Cyclops 统一命令入口。只包一层 pnpm 脚本，CI 仍直接调用 pnpm。
# `just --list` 查看全部命令。

set shell := ["bash", "-euo", "pipefail", "-c"]

# 列出命令
default:
    @just --list

# 安装工具链和依赖（新建 worktree 后先跑这个）
setup:
    mise install
    pnpm install

# 启动 admin + runner
dev:
    pnpm dev

# 改完代码必须通过：biome + typecheck + 依赖方向 + 文档链接 + test
check:
    pnpm check
    pnpm typecheck
    pnpm lint:deps
    pnpm lint:docs
    pnpm test

# 自动修复 biome 能修的问题
fix:
    pnpm fix

# 运行单元测试（services 的 *.integration.test.ts 需要本地数据库）
test:
    pnpm test

# 代码生成：prisma generate
gen:
    pnpm --filter @repo/db build

# 构建全部应用和包
build:
    pnpm build

# 启动本地 Postgres、Redis、Bull Board
services-up:
    tools/dev/dev-services.sh up

# 停止本地基础服务
services-down:
    tools/dev/dev-services.sh down

# 同步 Prisma schema 到数据库
db-push:
    pnpm db:push

# 启动 Prisma Studio（http://localhost:5555）
db-studio:
    pnpm db:studio
