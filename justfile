# Cyclops 统一命令入口。只包一层 pnpm 脚本，CI 仍直接调用 pnpm。
# `just --list` 查看全部命令。

set shell := ["bash", "-euo", "pipefail", "-c"]

# 列出命令
default:
    @just --list

# 安装工具链和依赖，生成 agent 配置（新建 worktree 后先跑这个）
setup:
    mise install
    pnpm install
    tools/ai/sync.sh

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

# 格式化指定文件（Claude Code 的 PostToolUse hook 会自动做；其他 agent 改完代码后手动跑）
fmt +files:
    pnpm exec biome format --write --no-errors-on-unmatched {{files}}

# 检查 agent 派生文件（CLAUDE.md 软链、.claude/skills、.codex/config.toml）与正本一致
ai-check:
    tools/ai/sync.sh
    test -z "$(git status --porcelain --untracked-files=all -- ':(glob)**/CLAUDE.md' .claude/skills .codex/config.toml)" || (git status --short -- ':(glob)**/CLAUDE.md' .claude/skills .codex/config.toml; echo 'agent 派生文件与正本不一致：执行 just setup 后提交' >&2; exit 1)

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

# 启动本地 agent 部署链路依赖：Postgres、Redis、EMQX（带认证）、OCI registry
local-up:
    docker --context orbstack compose --project-directory . -p cyclops-dev -f infra/docker/compose.dev.yaml up -d postgres redis emqx registry

# 停止本地 agent 部署链路依赖
local-down:
    docker --context orbstack compose --project-directory . -p cyclops-dev -f infra/docker/compose.dev.yaml down

# 跑阶段验收脚本（tools/e2e/<stage>-*.sh），只在本机 OrbStack 上执行
e2e stage:
    bash tools/e2e/{{stage}}-*.sh

# 用本地 agent 链路的配置启动 cyclops-web（端口 3000）
dev-web:
    bash tools/e2e/dev-web.sh
