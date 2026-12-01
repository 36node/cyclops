# apps/agent

Cyclops agent：跑在目标环境里（K8s 集群内，或 docker 主机上），通过 MQTT 接收 cyclops 下发的指令并执行。设计见 [ADR-0002](../../docs/adr/0002-declarative-deploy-with-agents.md)。

## 结构

- `src/agent.ts`：指令处理（校验、去重、过期、类型检查、按目标串行），不依赖 MQTT 和具体执行器，有单元测试。
- `src/reporter.ts`：主动上报各目标的工作负载状态（变化时和每 30 秒），cyclops 不轮询 agent。
- `src/executors/`：`helm.ts`（`helm upgrade --install`）、`compose.ts`（`docker compose up -d`）。
- `src/forwarder.ts`：观测数据的本地转发。同环境的 Alloy 把指标和日志写到这里，agent 带上凭证转给网关；只有两个固定的写入接口，不解析也不缓存数据。
- `src/index.ts`：装配：读配置、连 MQTT、遗嘱消息和心跳。
- `chart/`：helm 模式的安装包；`compose.yaml`：compose 模式的安装文件。两者都带一个可选的 Alloy（`chart/files/config.alloy`、`alloy/compose.alloy`），改完用 `alloy validate` 校验。
- `scripts/e2e-client.ts`：验收脚本用的最小 cyclops 侧客户端。

## 规则

- 协议（topic、消息 schema）只在 `@repo/agent-protocol` 里定义，agent 和 cyclops 共用。
- **指令集是固定的**：deploy、uninstall、status。不要加「执行任意命令」之类的入口；新增指令要先改协议并用 Zod 校验参数。
- 执行外部命令一律用 `src/exec.ts`（不经过 shell），参数里的名字都要过 `nameSchema`。
- 不依赖 `@repo/services`、`@repo/db`、`@repo/config`：agent 要能脱离 cyclops 的数据层单独打包运行。配置在 `src/config.ts` 里用 Zod 读环境变量。
- helm 模式不在集群内运行时必须显式设置 `CYCLOPS_KUBE_CONTEXT`，不使用当前 kube context。

## 命令

```bash
pnpm --filter agent test       # 单元测试
just e2e 1                     # 在本机 OrbStack 上装两个 agent 并验收（见 tools/e2e/）
just e2e 5                     # 观测数据通道的端到端验收
```
