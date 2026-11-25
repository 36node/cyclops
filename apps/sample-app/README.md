# sample-app

用 `.cyclops/` 声明部署的样例应用（helm），对应 [ADR-0002](../../docs/adr/0002-declarative-deploy-with-agents.md)。`tools/e2e/2-deploy.sh` 用它验收部署链路。

```text
.cyclops/
  cyclops.yaml     type、id、chart 目录、受管服务、可覆盖变量
  values.yaml      基础 values
  envs/uat.yaml    profile uat 的覆盖（release / namespace 默认 sample-app-uat）
chart/             应用自己的 helm chart
```

compose 版本见 `apps/sample-app-compose`。
