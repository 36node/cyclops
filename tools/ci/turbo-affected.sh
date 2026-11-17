#!/usr/bin/env bash
# 决定 CI 里 turbo typecheck / test 是全量跑还是只跑受影响的包。
#
# 用法：tools/ci/turbo-affected.sh <base-sha> <head-sha> >> "$GITHUB_OUTPUT"
#   不传参数（push 到 main 等场景）→ 全量。
#
# 输出：
#   turbo_args=--affected   只跑改动的包及其下游（TURBO_SCM_BASE / TURBO_SCM_HEAD 一并输出）
#   turbo_args=             全量
#
# turbo 只把 turbo.json 当成全局输入；根 package.json（typescript、vitest、pnpm overrides）、
# lockfile、工具链版本改了只会标记根包 `//`，各包的 typecheck / test 会被跳过。
# 所以下面这些文件一改就退回全量。
set -euo pipefail

GLOBAL_FILES=(
  package.json
  pnpm-lock.yaml
  pnpm-workspace.yaml
  mise.toml
  turbo.json
  .github/workflows/ci.yml
  tools/ci/turbo-affected.sh
)

base="${1:-}"
head="${2:-}"

full() {
  echo "Running all packages: $1" >&2
  echo "turbo_args="
}

if [ -z "$base" ] || [ -z "$head" ]; then
  full "no base/head (not a pull request)"
  exit 0
fi

if ! merge_base="$(git merge-base "$base" "$head" 2>/dev/null)"; then
  full "cannot find merge base of $base and $head"
  exit 0
fi

changed_global="$(git diff --name-only "$merge_base" "$head" -- "${GLOBAL_FILES[@]}")"
if [ -n "$changed_global" ]; then
  full "global files changed: $(echo "$changed_global" | tr '\n' ' ')"
  exit 0
fi

echo "Running affected packages since $merge_base" >&2
echo "turbo_args=--affected"
echo "scm_base=$merge_base"
echo "scm_head=$head"
