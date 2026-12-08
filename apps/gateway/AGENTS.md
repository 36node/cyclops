# apps/gateway

观测数据网关：各集群的 agent 把指标（Prometheus remote write）和日志（Loki push）转发到这里，网关校验 agent 凭证，按集群强制写上 `cluster` 标签，再写入管理集群的 Prometheus / Loki。设计见 [观测数据通道](../../docs/architecture/deploy/observability.md)。

## 结构

- `src/wire.ts`：protobuf 线格式的最小读写，只拆顶层字段，其余字节原样保留。
- `src/rewrite.ts`：改写 remote write（v1）和 Loki push 请求体里的集群标签。纯函数，测试里用 protobufjs 独立编解码来核对。
- `src/auth.ts`：用 Basic 认证里的 agent 凭证调 cyclops-web 的 `/api/agent/verify` 校验，结果短时间缓存。
- `src/server.ts`：两个写入接口（`/api/v1/write`、`/loki/api/v1/push`）和 `/healthz`。
- `scripts/e2e-push.ts`：验收脚本用，拿某个集群的凭证推一条带伪造标签的数据。

## 规则

- **状态码决定数据会不会丢**：采集端（Alloy）对 5xx 和 429 重试，对其他 4xx 直接丢弃。凭证不对才返回 401；凭证校验接口、上游连不上一律返回 5xx；上游返回 401 / 403 / 404 是网关自己配错了，也转成 502；上游没有接受的写入不能返回 2xx。
- 集群 id 只来自校验通过的用户名（`agent:<集群 id>`），不看请求体和请求头里的任何内容。cyclops 自己的服务账号不能写数据。
- 只改标签，不解析也不重建样本、exemplar、直方图、日志条目。不能改写的格式（remote write v2、Loki JSON）返回 415，不要原样放行。
- 解压前先检查 snappy 头里声明的长度，请求体有大小上限。
- 转给上游的认证头和租户头用网关自己的配置，不沿用采集端发来的。
- 不依赖 `@repo/services` 和数据层：网关是独立的无状态服务，可以水平扩展。配置在 `src/config.ts` 里用 Zod 读环境变量。

## 命令

```bash
pnpm --filter gateway test     # 单元测试
just e2e 5                     # 本机端到端验收：Alloy → agent → 网关 → Prometheus / Loki
```
