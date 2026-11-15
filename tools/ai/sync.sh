#!/usr/bin/env bash

# 生成各 coding agent 需要的派生文件。幂等，由 `just setup` 调用；
# `just ai-check`（CI 也会跑）检查派生文件与正本一致。
#
# 正本 → 派生：
#   各级 AGENTS.md      → 同目录 CLAUDE.md 软链（Claude Code 读取）
#   .agents/skills/     → .claude/skills 软链（Claude Code 读取；Codex 原生读 .agents/skills）
#   .mcp.json           → .codex/config.toml 的 [mcp_servers]（Codex 读取）

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

link() {
  local target="$1" link_path="$2"
  if [ -L "$link_path" ] && [ "$(readlink "$link_path")" = "$target" ]; then
    return 0
  fi
  if [ -e "$link_path" ] && [ ! -L "$link_path" ]; then
    echo "error: $link_path exists and is not a symlink; move its content into the canonical file first" >&2
    exit 1
  fi
  ln -sfn "$target" "$link_path"
  echo "linked $link_path -> $target"
}

# 1. AGENTS.md → CLAUDE.md
while IFS= read -r -d '' agents; do
  link "AGENTS.md" "$(dirname "$agents")/CLAUDE.md"
done < <(git ls-files -z --cached --others --exclude-standard -- 'AGENTS.md' '**/AGENTS.md')

# 2. skills
mkdir -p .claude
link "../.agents/skills" ".claude/skills"

# 3. .mcp.json → .codex/config.toml
mkdir -p .codex
node --input-type=module - .mcp.json .codex/config.toml <<'NODE'
import { readFileSync, writeFileSync } from "node:fs";

const [source, target] = process.argv.slice(2);
const { mcpServers = {} } = JSON.parse(readFileSync(source, "utf8"));

const str = (value) => JSON.stringify(String(value));
const lines = [
  "# 由 tools/ai/sync.sh 从 .mcp.json 生成，不要手改。",
  "# 修改 MCP server 请改 .mcp.json，然后执行 just setup（或 bash tools/ai/sync.sh）。",
];

for (const [name, server] of Object.entries(mcpServers)) {
  lines.push("", `[mcp_servers.${str(name)}]`);
  if (server.url) {
    lines.push(`url = ${str(server.url)}`);
  } else {
    lines.push(`command = ${str(server.command)}`);
    if (server.args?.length) {
      lines.push(`args = [${server.args.map(str).join(", ")}]`);
    }
  }
  const env = Object.entries(server.env ?? {});
  if (env.length) {
    lines.push(`env = { ${env.map(([k, v]) => `${str(k)} = ${str(v)}`).join(", ")} }`);
  }
}

const content = `${lines.join("\n")}\n`;
let current = "";
try {
  current = readFileSync(target, "utf8");
} catch {}
if (current !== content) {
  writeFileSync(target, content);
  console.log(`generated ${target}`);
}
NODE
