# sample-app

`.cyclops/uat/` 演示 [按目标声明部署](../../docs/runbooks/onboard-app.md)。先把 `chart/` 打包并发布到自己的 OCI 仓库，再由 GitHub Action 选择 `target: uat` 和 chart 版本。将 `env.yaml` 的 `cluster` 改成实际的 Cyclops 集群 ID，部署令牌要有目标命名空间权限。

```text
.cyclops/uat/
  env.yaml         集群、命名空间、应用名
  values.yaml      Helm values
chart/             应用的 Helm chart
```

同目录中的 `cyclops.yaml`、基础 `values.yaml` 和 `envs/uat.yaml` 仍供兼容性 E2E 使用。

## 兼容性 E2E 的 Secret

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
