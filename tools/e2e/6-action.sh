#!/bin/bash
# 阶段 6 验收：GitHub Action（.github/actions/deploy）的脚本，用本地构建的 CLI 镜像跑一遍。
# 和 CI 里的区别只有输入从哪里来：这里直接设环境变量，CI 里由 action.yml 从 with: 传入。
# 前提：cyclops-web 在运行（just dev-web），agent 已安装（just e2e 1 会装）。
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

require_local_cluster
require_web

CLI_IMAGE="cyclops/cli:dev"
(cd "$ROOT_DIR" && pnpm -s --filter cyclops-cli build >/dev/null &&
  docker build -q -f apps/cli/Dockerfile -t "$CLI_IMAGE" . >/dev/null)
info "ok: CLI 镜像 $CLI_IMAGE"

VERSION="0.1.0-action.$(date +%s)"
# 每次用一个新的 profile：「从没部署过」的用例依赖它没有任何部署记录
PROFILE="pr-$(date +%s | tail -c 7)"
OUTPUT="$(mktemp)"
SECRET_ARGS=(--app sample-app --cluster local-k8s --profile uat)

# 容器里访问本机的 cyclops 和 registry
run_action() {
  : >"$OUTPUT"
  env GITHUB_WORKSPACE="$ROOT_DIR/apps/sample-app" GITHUB_OUTPUT="$OUTPUT" \
    CYCLOPS_URL="http://host.docker.internal:3000" \
    CYCLOPS_REGISTRY="$CYCLOPS_REGISTRY_PULL" \
    INPUT_APP=sample-app INPUT_CLUSTER=local-k8s INPUT_PROFILE="$PROFILE" \
    INPUT_CLI_IMAGE="$CLI_IMAGE" INPUT_PLAIN_HTTP=true \
    "$@" bash "$ROOT_DIR/.github/actions/deploy/run.sh"
}
output() { sed -n "s/^$1=//p" "$OUTPUT"; }

# 样例应用声明了一个 Secret；PR 预览从来源 profile（uat）复制
printf '%s' "action-e2e-$RANDOM" | cyclops secret set "${SECRET_ARGS[@]}" --name SAMPLE_TOKEN >/dev/null

# ── 输入校验 ────────────────────────────────────────────────────────────────
if run_action env INPUT_ACTION=restart >/dev/null 2>&1; then
  fail "不认识的 action 没有被拒绝"
fi
if run_action env INPUT_VERSION="$VERSION" INPUT_ALIAS=uat INPUT_SET="not-a-pair" >/dev/null 2>&1; then
  fail "不是 key=value 的 set 没有被拒绝"
fi
info "ok: 不认识的 action、格式不对的 set 被拒绝"

# ── 从没部署过的 PR：清理不算失败 ───────────────────────────────────────────
run_action env INPUT_ACTION=uninstall >/dev/null || fail "卸载从没部署过的 profile 失败了"
[ "$(output status)" = "not-deployed" ] || fail "status 应为 not-deployed：$(cat "$OUTPUT")"
if run_action env INPUT_ACTION=uninstall INPUT_IF_DEPLOYED=false >/dev/null 2>&1; then
  fail "if-deployed=false 时卸载从没部署过的 profile 应当失败"
fi
info "ok: 清理从没部署过的 PR 预览不算失败（status=not-deployed）"

# ── 发布并部署成 PR 预览 ────────────────────────────────────────────────────
# set 改的是基础 values（profile 里写了的项仍然以 profile 为准），这里改一个 profile 没写的
run_action env INPUT_VERSION="$VERSION" INPUT_ALIAS=uat \
  INPUT_SET=$'image.tag=stable-alpine\n\n  image.repository=nginx  ' | grep -v '^  |' ||
  fail "action 部署失败"
[ "$(output status)" = "succeeded" ] || fail "status 应为 succeeded：$(cat "$OUTPUT")"
[ "$(output version)" = "$VERSION" ] || fail "version 输出不对：$(cat "$OUTPUT")"
ID="$(output deployment-id)"
[ -n "$ID" ] || fail "没有 deployment-id 输出"
api "$CYCLOPS_URL/api/deploy/deployments/$ID" | grep -q "\"profile\":\"$PROFILE\"" ||
  fail "deployment-id 对不上部署记录"
image="$(k -n "sample-app-$PROFILE" get deploy "sample-app-$PROFILE" -o jsonpath='{.spec.template.spec.containers[0].image}')"
[ "$image" = "nginx:stable-alpine" ] || fail "set 没有生效，镜像是 $image"
info "ok: 发布版本并部署成 sample-app-$PROFILE，set 生效，输出了部署 id、版本和结果"
[ -z "$(cd "$ROOT_DIR" && git status --porcelain apps/sample-app)" ] || fail "action 在工作目录里留下了文件"
info "ok: 没有在工作目录里留下文件"

# ── 部署失败时 action 失败，并交出结果 ──────────────────────────────────────
if run_action env INPUT_VERSION="0.0.0-does-not-exist" INPUT_PUBLISH=false >/dev/null 2>&1; then
  fail "部署不存在的版本应当失败"
fi
[ "$(output status)" = "failed" ] || fail "失败时 status 应为 failed：$(cat "$OUTPUT")"
info "ok: 失败时 action 失败，status=failed"

# ── 卸载 ────────────────────────────────────────────────────────────────────
run_action env INPUT_ACTION=uninstall | grep -v '^  |' || fail "action 卸载失败"
[ "$(output status)" = "succeeded" ] || fail "卸载的 status 应为 succeeded：$(cat "$OUTPUT")"
if h -n "sample-app-$PROFILE" status "sample-app-$PROFILE" >/dev/null 2>&1; then
  fail "release 还在"
fi
info "ok: 卸载"

cyclops secret delete "${SECRET_ARGS[@]}" --all >/dev/null
k delete ns "sample-app-$PROFILE" --wait=false >/dev/null 2>&1 || true
rm -f "$OUTPUT"
info "阶段 6（GitHub Action）通过"
