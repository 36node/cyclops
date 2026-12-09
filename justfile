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
    tools/dev/worktree-env.sh

# 启动 admin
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

# 启动本地依赖（Postgres、Redis、EMQX、Prometheus、Loki、OCI registry）：本机已有的直接用，并准备好这个 worktree 的库
services-up:
    tools/dev/dev-services.sh up

# 停止本地基础服务
services-down:
    tools/dev/dev-services.sh down

# 仅本地原型开发：直接同步 schema（共享数据库禁止使用）
db-push:
    pnpm db:push

# 应用已提交的数据库迁移
db-migrate:
    pnpm db:migrate

# 生成开发迁移（仅本地库）
db-migrate-dev name:
    pnpm --filter @repo/db migrate:dev --name {{name}}

# 启动 Prisma Studio（http://localhost:5555）
db-studio:
    pnpm db:studio

# 跑阶段验收脚本（tools/e2e/<stage>-*.sh），只在本机 OrbStack 上执行
e2e stage:
    bash tools/e2e/{{stage}}-*.sh

# 用本地 agent 链路的配置启动 cyclops-web（端口见 tools/dev/worktree.sh：主目录 3000）
dev-web:
    bash tools/e2e/dev-web.sh
