# apps/cli

cyclops CLI：在应用仓库（或它的 CI）里运行，读取 `.cyclops/`，发布版本并部署。设计见 [ADR-0002](../../docs/adr/0002-declarative-deploy-with-agents.md)。

- `src/bundle.ts`：读取并校验 `.cyclops/`（schema 在 `@repo/agent-protocol` 的 `manifest.ts`，和 cyclops 共用）。
- `src/api.ts`：调用 cyclops 的部署 API（`/api/deploy/*`，Bearer token）。
- `src/secret.ts`：`secret list|set|delete`。个人令牌按「集群 + 命名空间 + 应用名称」定位（`/api/deploy/secrets`；不带 `--app` 是命名空间的共享 Secrets），应用 token 按「应用 id + 集群 + profile」（`/api/deploy/targets/secrets`）。值从标准输入读，在终端里是不回显的输入；在本机用集群公钥加密（`@repo/agent-protocol/secret`），加密上下文用接口返回的，不自己拼。不要加从命令行参数或环境变量读值的方式。
- `src/index.ts`：命令入口：`release`、`deploy`（`--uninstall` 卸载）、`apply`、`clusters`、`secret`。
- `src/apply.ts`：`apply`，用个人令牌按「集群 + 命名空间 + 名称」创建或更新应用并部署，不读 `.cyclops/`（见 `docs/plans/2026-12-07-ci-deploy-ui-apps.md`）。
- `src/wait.ts`：等部署结果、打印 agent 输出，`deploy` 和 `apply` 共用。

规则：CLI 只通过 HTTP 和 cyclops 交互，不连 MQTT、不依赖 `@repo/services`；helm 应用的 chart 用本机的 `helm` 打包并推到 OCI registry。

```bash
pnpm --filter @36node/cyclops-cli start -- help
just e2e 2      # 用样例应用验收发布和部署
just e2e 6      # 验收根目录的 action.yml（它安装 npm 上的 CLI，或用 cli-path 指定本地构建的；改了 deploy / release 的参数要同步改 tools/deploy-action/run.sh）
```
