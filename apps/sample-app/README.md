# sample-app

用 `.cyclops/` 声明部署的样例应用（helm），对应 [ADR-0002](../../docs/adr/0002-declarative-deploy-with-agents.md)。`tools/e2e/2-deploy.sh` 用它验收部署链路。

```text
.cyclops/
  cyclops.yaml     type、id、chart 目录、受管服务、可覆盖变量
  values.yaml      基础 values
  envs/uat.yaml    profile uat 的覆盖（release / namespace 默认 sample-app-uat）
chart/             应用自己的 helm chart
```

## Secret

`cyclops.yaml` 的 `secrets` 里只写变量名。值在 cyclops 的应用详情页「Secret」里按集群录入（或 `cyclops secret set`），在录入的地方用目标集群的公钥加密，只保存在目标集群的 K8s Secret `<release>-cyclops-secrets` 里。部署时缺少任何一个都会被拒绝。

部署时 cyclops 往 values 里注入两个值，chart 里这样用（见 `chart/templates/app.yaml`）：

```yaml
# Pod 模板的 annotation：Secret 的内容变了才会变，用来在只改了 Secret 时触发重启
cyclops.36node.com/secret-checksum: {{ (.Values.cyclops).secretChecksum | quote }}
# 容器：把 Secret 里的变量都作为环境变量
envFrom:
  - secretRef:
      name: {{ (.Values.cyclops).secretName }}
```
