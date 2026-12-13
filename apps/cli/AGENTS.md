# apps/cli

Cyclops CLI 按「集群 + 命名空间 + 名称」部署已发布的 OCI Helm chart。GitHub Action 会读取 `.cyclops/<target>/`，CLI 接收显式参数。见[接入手册](../../docs/runbooks/onboard-app.md)。

- `src/index.ts`：命令入口 `deploy`、`clusters`、`secret`。
- `src/api.ts`：调用 Cyclops 的部署 API（`/api/deploy/*`，Bearer token）。
- `src/deploy.ts`：按名称创建、部署和清理应用。
- `src/secret.ts`：按集群、命名空间和应用名管理应用 Secret。值从标准输入或终端隐藏输入读取，用接口返回的公钥与上下文在本机加密。不要增加从命令行参数或环境变量读明文的方式。
- `src/wait.ts`：等待部署结果和打印 agent 输出。

CLI 只通过 HTTP 调用 Cyclops，无 MQTT 和 `@repo/services` 依赖。打包和推送 Helm chart 由应用仓库的构建流程负责。

```bash
pnpm --filter @36node/cyclops-cli start -- help
just e2e 2
just e2e 6
```
