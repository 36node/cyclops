# apps/agent

Cyclops agent：跑在目标 K8s 集群里，通过 MQTT 接收 cyclops 下发的指令并执行。设计见 [ADR-0002](../../docs/adr/0002-declarative-deploy-with-agents.md)。

## 结构

- `src/agent.ts`：指令处理（校验、去重、过期、类型检查、按目标串行），不依赖 MQTT 和具体执行器，有单元测试。
- `src/reporter.ts`：主动上报各目标的工作负载状态（变化时和每 30 秒），cyclops 不轮询 agent。
- `src/keypair.ts`：集群的密钥对，存在 agent 所在 namespace 的 K8s Secret 里；`src/executors/secrets.ts`：应用的 K8s Secret（写入、检查、复制、校验值）；`src/executors/namespace-secrets.ts`：命名空间级的共享 Secrets 和仓库凭证，以及拉 chart 时给 helm 的临时 registry config；`src/executors/registry-tags.ts`：直接问 OCI 仓库的标签列表（chart 版本）。
- `src/executors/`：`helm.ts`（`helm upgrade --install`）。目前只有这一种（[ADR-0003](../../docs/adr/0003-k8s-only-action-trigger-secrets.md)）。
- `src/forwarder.ts`：观测数据的本地转发。同集群的 Alloy 把指标和日志写到这里，agent 带上凭证转给网关；只有两个固定的写入接口，不解析也不缓存数据。
- `src/index.ts`：装配：读配置、连 MQTT、遗嘱消息和心跳。
- 安装包和控制端是同一个 chart（`infra/helm/cyclops`，`agent.enabled` 打开，[ADR-0012](../../docs/adr/0012-one-chart-with-switches.md)）：模板是 `templates/agent.yaml`、`templates/agent-alloy.yaml`，可选的 Alloy 配置在 `files/config.alloy`，改完用 `alloy validate` 校验。
- `scripts/e2e-client.ts`：验收脚本用的最小 cyclops 侧客户端。

## 规则

- 协议（topic、消息 schema）只在 `@repo/agent-protocol` 里定义，agent 和 cyclops 共用。
- **指令集是固定的**（见 `@repo/agent-protocol` 的 `ACTIONS`）。不要加「执行任意命令」之类的入口；新增指令要先改协议并用 Zod 校验参数。
- 执行外部命令一律用 `src/exec.ts`（不经过 shell），参数里的名字都要过 `nameSchema`。
- 不依赖 `@repo/services`、`@repo/db`、`@repo/config`：agent 要能脱离 cyclops 的数据层单独打包运行。配置在 `src/config.ts` 里用 Zod 读环境变量。
- Secret 的值不能出现在日志、上报和错误信息里：写 K8s Secret 时内容走标准输入（`exec` 的 `input`），输出标 `sensitiveOutput`；没有、也不要加读出值的指令。
- 不在集群内运行时必须显式设置 `CYCLOPS_KUBE_CONTEXT`，不使用当前 kube context。

## 命令

```bash
pnpm --filter agent test       # 单元测试
just e2e 1                     # 在本机 OrbStack 上装 agent 并验收（见 tools/e2e/）
just e2e 5                     # 观测数据通道的端到端验收
```
