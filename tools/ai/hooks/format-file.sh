#!/usr/bin/env bash

# Claude Code PostToolUse hook：Edit / Write 之后用 biome 格式化改过的文件。
# 手动执行的等价命令：just fmt <file>…（Codex 等没有 hook 的工具改完代码后自己跑）。
# 永远以 0 退出，格式化失败不阻塞 agent。

file="$(node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(JSON.parse(s).tool_input?.file_path??"")}catch{}})')"

case "$file" in
  *.ts | *.tsx | *.js | *.jsx | *.mjs | *.cjs | *.json | *.jsonc | *.css) ;;
  *) exit 0 ;;
esac

[ -f "$file" ] || exit 0
cd "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}" || exit 0
pnpm exec biome format --write --no-errors-on-unmatched "$file" > /dev/null 2>&1 || true
exit 0
