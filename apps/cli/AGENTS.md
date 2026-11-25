# apps/cli

cyclops CLI：在应用仓库（或它的 CI）里运行，读取 `.cyclops/`，发布版本并部署。设计见 [ADR-0002](../../docs/adr/0002-declarative-deploy-with-agents.md)。

- `src/bundle.ts`：读取并校验 `.cyclops/`（schema 在 `@repo/agent-protocol` 的 `manifest.ts`，和 cyclops 共用）。
- `src/api.ts`：调用 cyclops 的部署 API（`/api/deploy/*`，Bearer token）。
- `src/index.ts`：`release`、`deploy`、`envs` 三个命令。

规则：CLI 只通过 HTTP 和 cyclops 交互，不连 MQTT、不依赖 `@repo/services`；helm 应用的 chart 用本机的 `helm` 打包并推到 OCI registry。

```bash
pnpm --filter cyclops-cli start -- help
just e2e 2      # 用样例应用验收发布和部署
```
