#!/bin/bash
# 阶段 2 验收：CLI 发布 .cyclops/ → cyclops 下发 → agent 执行，部署成功，再卸载干净。
# 前提：cyclops-web 在运行（just dev-web），agent 已安装（just e2e 1 会装）。
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

require_local_cluster
require_web
VERSION="0.1.0-e2e.$(date +%s)"

envs="$(cyclops clusters)"
echo "$envs" | grep -q "^local-k8s.*online" || fail "集群 local-k8s 不在线：$envs"
info "ok: 集群 local-k8s 在线"

api() { curl -s -H "authorization: Bearer $CYCLOPS_TOKEN" -H "content-type: application/json" "$@"; }
REF='"appId":"sample-app","environmentId":"local-k8s","profile":"uat"'
QS='appId=sample-app&environmentId=local-k8s&profile=uat'

# ── helm 应用 → local-k8s ──────────────────────────────────────────────────
cyclops release --dir "$ROOT_DIR/apps/sample-app" --version "$VERSION" \
  --registry "$CYCLOPS_REGISTRY" --pull-registry "$CYCLOPS_REGISTRY_PULL" --plain-http
# 上一次运行中途失败时可能留下变量覆盖，先清掉
api -X PUT "$CYCLOPS_URL/api/deploy/targets/variables" -d "{$REF,\"values\":{}}" >/dev/null
# 上一次运行最后删的 namespace 可能还没删完
k wait --for=delete ns/sample-app-uat ns/sample-app-pr-1 --timeout=180s >/dev/null 2>&1 || true

# ── Secret：值只在目标集群里，cyclops 只转发密文（ADR-0003）────────────────────
SECRET_ARGS=(--app sample-app --cluster local-k8s --profile uat)
SECRET_ONE="e2e-secret-one-$(date +%s)-$RANDOM"
SECRET_TWO="e2e-secret-two-$(date +%s)-$RANDOM"
uat_secret() { k -n sample-app-uat get secret sample-app-uat-cyclops-secrets "$@"; }
cyclops secret delete "${SECRET_ARGS[@]}" --all >/dev/null
if out="$(cyclops deploy "${SECRET_ARGS[@]}" --version "$VERSION" 2>&1)"; then
  fail "缺少声明的 Secret 时部署没有被拒绝"
fi
echo "$out" | grep -q "缺少 Secret：SAMPLE_TOKEN" || fail "缺 Secret 的报错没有说明缺哪个: $out"
info "ok: 缺少声明的 Secret 时拒绝部署，并说明缺哪个"

# 录入期间旁听 broker 上的所有消息，之后确认里面没有明文
MQTT_DUMP="$(mktemp)"
docker rm -f cyclops-e2e-mqtt-dump >/dev/null 2>&1 || true
docker run -d --name cyclops-e2e-mqtt-dump eclipse-mosquitto:2 mosquitto_sub -h host.docker.internal \
  -u "$MQTT_USERNAME" -P "$MQTT_PASSWORD" -t 'cyclops/#' -v >/dev/null
sleep 2
printf '%s' "$SECRET_ONE" | cyclops secret set "${SECRET_ARGS[@]}" --name SAMPLE_TOKEN | grep -q "SAMPLE_TOKEN.*已设置" ||
  fail "设置 Secret 失败"
[ "$(uat_secret -o jsonpath='{.data.SAMPLE_TOKEN}' | base64 -d)" = "$SECRET_ONE" ] || fail "集群里的 Secret 不是录入的值"
info "ok: Secret 在部署之前就能录入，值写进了目标集群"

out="$(cyclops deploy --app sample-app --cluster local-k8s --profile uat --version "$VERSION")"
echo "$out"
echo "$out" | grep -q "STATUS: deployed" || fail "部署日志不完整（没有 helm 的输出）"
wait_for "sample-app-uat 2 个副本就绪" 120 \
  k -n sample-app-uat wait --for=condition=Available deploy/sample-app-uat --timeout=1s
[ "$(k -n sample-app-uat get deploy sample-app-uat -o jsonpath='{.spec.replicas}')" = "2" ] ||
  fail "profile uat 的 replicas 覆盖没有生效"
info "ok: profile 的 values 覆盖生效（replicas=2）"

pod_token() { k -n "$1" exec "deploy/$1" -- printenv SAMPLE_TOKEN 2>/dev/null; }
[ "$(pod_token sample-app-uat)" = "$SECRET_ONE" ] || fail "应用没有通过 Secret 拿到值"
# 只改 Secret 再部署：注入的校验值变了，Pod 重启后拿到新值
printf '%s' "$SECRET_TWO" | cyclops secret set "${SECRET_ARGS[@]}" --name SAMPLE_TOKEN >/dev/null
cyclops deploy "${SECRET_ARGS[@]}" --version "$VERSION" >/dev/null
token_is_two() { [ "$(pod_token sample-app-uat)" = "$SECRET_TWO" ]; }
wait_for "只改 Secret 再部署后 Pod 拿到新值" 120 token_is_two
k -n sample-app-uat rollout status deploy/sample-app-uat --timeout=120s >/dev/null
# 校验值会出现在 Pod 的 annotation 里，不能是内容的普通摘要
checksum="$(k -n sample-app-uat get deploy sample-app-uat -o jsonpath='{.spec.template.metadata.annotations.cyclops\.36node\.com/secret-checksum}')"
[ -n "$checksum" ] || fail "values 里没有注入 secretChecksum"
if uat_secret -o json | python3 -c '
import base64, hashlib, json, sys
data = json.load(sys.stdin)["data"]
checksum = sys.argv[1]
plain = [base64.b64decode(v) for v in data.values()]
guesses = [hashlib.sha256(p).hexdigest() for p in plain] + [hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()]
sys.exit(0 if any(g.startswith(checksum) or checksum in g for g in guesses) else 1)' "$checksum"; then
  fail "secretChecksum 是值的普通摘要，可以被离线猜出来"
fi
info "ok: 应用通过 Secret 拿到值；只改 Secret 再部署会重启并拿到新值"

# 明文不能出现在 cyclops 的数据库和 broker 上的消息里
docker logs cyclops-e2e-mqtt-dump >"$MQTT_DUMP" 2>&1
docker rm -f cyclops-e2e-mqtt-dump >/dev/null
grep -q "secret.set" "$MQTT_DUMP" || fail "没有旁听到 secret.set 指令，旁听本身没生效"
DB_DUMP="$(mktemp)"
compose_dev exec -T postgres pg_dump -U postgres -d cyclops --data-only --inserts >"$DB_DUMP" 2>/dev/null
grep -q "sample-app" "$DB_DUMP" || fail "数据库导出是空的，检查本身没生效"
for value in "$SECRET_ONE" "$SECRET_TWO"; do
  encoded="$(printf '%s' "$value" | base64)"
  for needle in "$value" "$encoded"; do
    if grep -qF "$needle" "$MQTT_DUMP"; then fail "broker 上的消息里出现了 Secret 的值"; fi
    if grep -qF "$needle" "$DB_DUMP"; then fail "cyclops 的数据库里出现了 Secret 的值"; fi
  done
done
grep -q "SAMPLE_TOKEN" "$DB_DUMP" || fail "cyclops 没有登记变量名"
rm -f "$MQTT_DUMP" "$DB_DUMP"
info "ok: 数据库和 broker 上的消息里都没有 Secret 的值（只有变量名）"

# 状态由 agent 主动上报、cyclops 存库：不发任何查询，等上报的快照变成 2/2
target_ready() {
  curl -s -H "authorization: Bearer $CYCLOPS_TOKEN" "$CYCLOPS_URL/api/deploy/targets?environmentId=local-k8s" |
    python3 -c '
import json, sys
rows = [t for t in json.load(sys.stdin)["targets"] if t["appId"] == "sample-app" and t["profile"] == "uat"]
live = rows[0]["live"] if rows else None
ok = bool(live) and live["installed"] and any(w["ready"] == 2 and w["desired"] == 2 for w in live["workloads"])
sys.exit(0 if ok else 1)'
}
wait_for "agent 上报的状态变成 2/2" 60 target_ready

# ── 功能对齐：变量覆盖、服务操作、日志、回滚（都经 cyclops 的 API）──────────────

# 变量覆盖：replicas 改成 3，重新部署后生效（优先级高于 profile 里的 2）
api -X PUT "$CYCLOPS_URL/api/deploy/targets/variables" -d "{$REF,\"values\":{\"replicas\":\"3\"}}" |
  grep -q '"value":3' || fail "保存变量覆盖失败"
api -X PUT "$CYCLOPS_URL/api/deploy/targets/variables" -d "{$REF,\"values\":{\"message\":\"x\"}}" |
  grep -q "VARIABLE_INVALID" || fail "不允许覆盖的变量被接受了"
api -X PUT "$CYCLOPS_URL/api/deploy/targets/variables" -d "{$REF,\"values\":{\"replicas\":\"3\"}}" >/dev/null
cyclops deploy --app sample-app --cluster local-k8s --profile uat --version "$VERSION" >/dev/null
[ "$(k -n sample-app-uat get deploy sample-app-uat -o jsonpath='{.spec.replicas}')" = "3" ] ||
  fail "变量覆盖没有生效"
info "ok: 变量覆盖生效（replicas=3），不可覆盖的变量被拒绝"

# 服务操作
api -X POST "$CYCLOPS_URL/api/deploy/targets/actions" -d "{$REF,\"action\":\"scale\",\"service\":\"sample-app-uat\",\"replicas\":1}" |
  grep -q '"ok":true' || fail "扩缩容失败"
[ "$(k -n sample-app-uat get deploy sample-app-uat -o jsonpath='{.spec.replicas}')" = "1" ] || fail "扩缩容没有生效"
api -X POST "$CYCLOPS_URL/api/deploy/targets/actions" -d "{$REF,\"action\":\"restart\",\"service\":\"sample-app-uat\"}" |
  grep -q '"ok":true' || fail "重启失败"
api -X POST "$CYCLOPS_URL/api/deploy/targets/actions" -d "{$REF,\"action\":\"restart\",\"service\":\"coredns\"}" |
  grep -q "AGENT_REQUEST_FAILED" || fail "不属于应用的服务没有被拒绝"
info "ok: 扩缩容、重启；不属于应用的服务被拒绝"

# 日志
wait_for "有就绪的实例" 60 k -n sample-app-uat wait --for=condition=Available deploy/sample-app-uat --timeout=1s
api "$CYCLOPS_URL/api/deploy/targets/logs?$QS&service=sample-app-uat&tail=50" >"${TMPDIR:-/tmp}/cyclops-e2e-logs.json"
grep -q "sample-app-uat-" "${TMPDIR:-/tmp}/cyclops-e2e-logs.json" || fail "日志接口没有返回实例的日志: $(head -c 300 "${TMPDIR:-/tmp}/cyclops-e2e-logs.json")"
info "ok: 日志"

# 清掉变量覆盖，后面的检查不受影响
api -X PUT "$CYCLOPS_URL/api/deploy/targets/variables" -d "{$REF,\"values\":{}}" >/dev/null

# 不在线的集群、不存在的 profile 都要被 cyclops 拒绝
if cyclops deploy --app sample-app --cluster "$OTHER_ENV" --profile uat >/dev/null 2>&1; then
  fail "部署到没有 agent 在线的集群没有被拒绝"
fi
if cyclops deploy --app sample-app --cluster local-k8s --profile nope >/dev/null 2>&1; then
  fail "不存在的 profile 被接受"
fi
info "ok: 不在线的集群和未知 profile 被拒绝"

cyclops deploy --app sample-app --cluster local-k8s --profile uat --uninstall
if h status sample-app-uat -n sample-app-uat >/dev/null 2>&1; then fail "卸载后 release 还在"; fi
[ "$(uat_secret -o jsonpath='{.data.SAMPLE_TOKEN}' | base64 -d)" = "$SECRET_TWO" ] || fail "卸载把 Secret 也删了"
cyclops secret list "${SECRET_ARGS[@]}" | grep -q "SAMPLE_TOKEN.*已设置" || fail "卸载后 cyclops 看不到保留的 Secret"
info "ok: helm 应用已卸载，Secret 保留"

# ── 动态 profile（PR 预览环境的做法）──────────────────────────────────────────
cyclops release --dir "$ROOT_DIR/apps/sample-app" --version "$VERSION-pr" \
  --registry "$CYCLOPS_REGISTRY" --pull-registry "$CYCLOPS_REGISTRY_PULL" --plain-http \
  --alias pr-1=uat >/dev/null
cyclops deploy --app sample-app --cluster local-k8s --profile pr-1 --version "$VERSION-pr" >/dev/null
h status sample-app-pr-1 -n sample-app-pr-1 >/dev/null 2>&1 || fail "别名 profile 没有部署成 sample-app-pr-1"
# pr-1 没有录过 Secret：部署时由 agent 在集群内从来源 profile（uat）的 Secret 复制
k -n sample-app-pr-1 rollout status deploy/sample-app-pr-1 --timeout=120s >/dev/null
[ "$(pod_token sample-app-pr-1)" = "$SECRET_TWO" ] || fail "PR 预览没有从来源 profile 复制到 Secret"
info "ok: PR 预览的 Secret 从来源 profile 在集群内复制"
# 之后又发布了一个不带 pr-1 的版本（别的 PR 或 main 发的）。卸载 pr-1 不指定版本，
# 必须按它上一次的部署记录来卸载，而不是按最新版本
cyclops release --dir "$ROOT_DIR/apps/sample-app" --version "$VERSION-later" \
  --registry "$CYCLOPS_REGISTRY" --pull-registry "$CYCLOPS_REGISTRY_PULL" --plain-http >/dev/null
cyclops deploy --app sample-app --cluster local-k8s --profile pr-1 --uninstall >/dev/null ||
  fail "发布了新版本之后，不指定版本就卸载不了 pr-1"
if h status sample-app-pr-1 -n sample-app-pr-1 >/dev/null 2>&1; then fail "pr-1 没有被卸载"; fi
if k -n sample-app-pr-1 get secret sample-app-pr-1-cyclops-secrets >/dev/null 2>&1; then
  fail "PR 预览卸载后，复制来的 Secret 没有删掉"
fi
k delete ns sample-app-pr-1 --wait=false >/dev/null 2>&1 || true
info "ok: --alias 生成的 profile 部署成独立实例（sample-app-pr-1），之后不指定版本也能卸载"

# 从没部署过的 profile 卸载：明确报「没有部署」，不是静默成功
code="$(curl -s -o /dev/null -w '%{http_code}' -H "authorization: Bearer $CYCLOPS_TOKEN" -H "content-type: application/json" \
  -X POST "$CYCLOPS_URL/api/deploy/deployments" -d '{"appId":"sample-app","environmentId":"local-k8s","profile":"never","action":"uninstall"}')"
[ "$code" = "409" ] || fail "卸载从没部署过的 profile 应该返回 409，实际 $code"
info "ok: 卸载从没部署过的 profile 返回 409"

# 清除：连同 Secret 一起删
cyclops secret delete "${SECRET_ARGS[@]}" --all >/dev/null
if uat_secret >/dev/null 2>&1; then fail "清除后 Secret 还在"; fi
k delete ns sample-app-uat --wait=false >/dev/null 2>&1 || true
info "ok: 清除后 Secret 不在了"

info "阶段 2 通过"
