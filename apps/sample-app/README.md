# sample-app

`.cyclops/uat/` 演示 [按目标声明部署](../../docs/runbooks/onboard-app.md)。先把 `chart/` 打包并发布到自己的 OCI 仓库，再由 GitHub Action 选择 `target: uat` 和 chart 版本。将 `env.yaml` 的 `cluster` 改成实际的 Cyclops 集群 ID，部署令牌要有目标命名空间权限。

```text
.cyclops/uat/
  env.yaml         集群、命名空间、应用名
  values.yaml      Helm values
chart/             应用的 Helm chart
```

## 应用 Secret

第一次用 `action: create-only` 保存应用，再用 `cyclops secret set SAMPLE_TOKEN --cluster local-k8s --namespace sample-app-uat --app sample-app-uat` 录入测试值。应用通过 agent 注入的 `cyclops.secretName` 读取应用 Secret。部署时 agent 会在 Pod 模板注入 `cyclops.secretChecksum`，部署新的 Secret 内容时会触发滚动更新。

样例验收见本仓库的 `just e2e 2` 和 `just e2e 6`。
