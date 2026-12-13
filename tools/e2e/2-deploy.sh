#!/bin/bash
# 验收按名称部署、应用 Secret、部署记录和完整清理。
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

require_local_cluster
require_web
cyclops clusters | grep -q "^$LOCAL_ENV.*online" || fail "集群 $LOCAL_ENV 不在线"

STAMP="$(date +%s)"
APP="sample-app-$STAMP"
PREVIEW="sample-pr-$STAMP"
VERSION="0.1.0-e2e.$STAMP"
CHART="oci://$CYCLOPS_REGISTRY_PULL/charts/sample-app"
VALUES="$ROOT_DIR/apps/sample-app/.cyclops/uat/values.yaml"
TMP="$(mktemp -d)"
APP_ARGS=(--cluster "$LOCAL_ENV" --namespace "$APP" --name "$APP")
PREVIEW_ARGS=(--cluster "$LOCAL_ENV" --namespace "$PREVIEW" --name "$PREVIEW")
SECRET_ARGS=(--cluster "$LOCAL_ENV" --namespace "$APP" --app "$APP")
issue_personal_token
stop_capture() {
  if [ -n "${DUMP_PID:-}" ]; then
    kill "$DUMP_PID" 2>/dev/null || true
    wait "$DUMP_PID" 2>/dev/null || true
    DUMP_PID=""
  fi
}
cleanup() {
  stop_capture
  named_cyclops deploy "${PREVIEW_ARGS[@]}" --action delete >/dev/null 2>&1 || true
  named_cyclops deploy "${APP_ARGS[@]}" --action delete >/dev/null 2>&1 || true
  k delete namespace "$APP" "$PREVIEW" --ignore-not-found --wait=false >/dev/null 2>&1 || true
  revoke_personal_token
  rm -r "$TMP"
}
trap cleanup EXIT

publish_chart "$ROOT_DIR/apps/sample-app/chart" "$VERSION" "$TMP"
deploy_sample() {
  named_cyclops deploy "${APP_ARGS[@]}" --chart "$CHART" --chart-version "$VERSION" \
    --values-file "$VALUES" --set "fullnameOverride=$APP" --result-file "$TMP/result.json" "$@"
}

deploy_sample --action create-only
jq -e '.status == "saved"' "$TMP/result.json" >/dev/null
if h status "$APP" -n "$APP" >/dev/null 2>&1; then fail "create-only 安装了 Helm release"; fi

SECRET_ONE="e2e-secret-one-$STAMP-$RANDOM"
SECRET_TWO="e2e-secret-two-$STAMP-$RANDOM"
uat_secret() { k -n "$APP" get secret "$APP-cyclops-secrets" "$@"; }
pod_token() { k -n "$APP" exec "deploy/$APP" -- printenv SAMPLE_TOKEN 2>/dev/null; }

(cd "$ROOT_DIR/apps/agent" && NODE_OPTIONS="--require dotenv/config" \
  exec ./node_modules/.bin/tsx scripts/e2e-client.ts dump "$MQTT_ROOT/env/#") >"$TMP/mqtt.log" 2>&1 &
DUMP_PID=$!
wait_for "旁听连上本地 broker" 30 grep -q "^# subscribed" "$TMP/mqtt.log"

printf '%s' "$SECRET_ONE" | named_cyclops secret set SAMPLE_TOKEN "${SECRET_ARGS[@]}" >/dev/null
[ "$(uat_secret -o jsonpath='{.data.SAMPLE_TOKEN}' | base64 -d)" = "$SECRET_ONE" ] || fail "应用 Secret 没有写入"
deploy_sample
jq -e '.status == "succeeded" and (.id | length > 0)' "$TMP/result.json" >/dev/null
wait_for "两个副本就绪" 120 k -n "$APP" rollout status "deploy/$APP" --timeout=1s
[ "$(k -n "$APP" get "deploy/$APP" -o jsonpath='{.spec.replicas}')" = 2 ] || fail "values 文件的副本数未生效"
[ "$(pod_token)" = "$SECRET_ONE" ] || fail "Pod 没有读取应用 Secret"
personal_api() {
  curl -fsS -H "authorization: Bearer $E2E_PERSONAL_TOKEN" "$@"
}
DEPLOY_ID="$(jq -r .id "$TMP/result.json")"
personal_api "$CYCLOPS_URL/api/deploy/deployments/$DEPLOY_ID" |
  jq -e '.deployment.status == "succeeded" and .deployment.snapshot.installed' >/dev/null
info "ok: 按名称部署后，个人令牌可访问部署记录和 agent 快照"

first_checksum="$(k -n "$APP" get "deploy/$APP" -o jsonpath='{.spec.template.metadata.annotations.cyclops\.36node\.com/secret-checksum}')"
printf '%s' "$SECRET_TWO" | named_cyclops secret set SAMPLE_TOKEN "${SECRET_ARGS[@]}" >/dev/null
deploy_sample --set replicas=3
k -n "$APP" rollout status "deploy/$APP" --timeout=120s >/dev/null
[ "$(k -n "$APP" get "deploy/$APP" -o jsonpath='{.spec.replicas}')" = 3 ] || fail "--set 没有覆盖 values"
[ "$(pod_token)" = "$SECRET_TWO" ] || fail "更新后 Pod 没有读取新 Secret"
checksum="$(k -n "$APP" get "deploy/$APP" -o jsonpath='{.spec.template.metadata.annotations.cyclops\.36node\.com/secret-checksum}')"
[ -n "$checksum" ] && [ "$checksum" != "$first_checksum" ] || fail "Secret 校验值没有更新"

stop_capture
grep -q "secret.set" "$TMP/mqtt.log" || fail "没有捕获到 Secret 写入指令"
pg_dump_local --data-only --inserts >"$TMP/db.sql"
grep -q "$APP" "$TMP/db.sql" || fail "数据库导出没有测试应用"
for value in "$SECRET_ONE" "$SECRET_TWO"; do
  for needle in "$value" "$(printf '%s' "$value" | base64)"; do
    if grep -qF "$needle" "$TMP/db.sql" "$TMP/mqtt.log"; then
      fail "本地数据库或 broker 消息里出现了 Secret 的值"
    fi
  done
done
info "ok: values 覆盖、应用 Secret 更新和数据库不保存明文"

named_cyclops deploy "${PREVIEW_ARGS[@]}" --chart "$CHART" --chart-version "$VERSION" \
  --set "fullnameOverride=$PREVIEW"
if k -n "$PREVIEW" get secret "$PREVIEW-cyclops-secrets" >/dev/null 2>&1; then
  fail "另一个预览继承了应用 Secret"
fi
named_cyclops deploy "${PREVIEW_ARGS[@]}" --action delete
k -n "$APP" get "deploy/$APP" >/dev/null || fail "删除预览影响了其他应用"

named_cyclops deploy "${APP_ARGS[@]}" --action delete --result-file "$TMP/result.json"
jq -e '.status == "deleted" or .status == "not-found"' "$TMP/result.json" >/dev/null
if h status "$APP" -n "$APP" >/dev/null 2>&1 || uat_secret >/dev/null 2>&1; then
  fail "应用或应用 Secret 未清理"
fi
k get namespace "$APP" >/dev/null
named_cyclops deploy "${APP_ARGS[@]}" --action delete --result-file "$TMP/result.json"
jq -e '.status == "not-found"' "$TMP/result.json" >/dev/null
info "阶段 2 通过：按名称部署、Secret 和幂等清理"
