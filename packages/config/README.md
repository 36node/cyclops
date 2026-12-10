# @repo/config

运行时环境变量的唯一读取点（server-only），给 `@repo/services` 和各外部系统 client 使用。

## 环境变量

环境变量通过 `@t3-oss/env-nextjs` 进行校验，定义在 `env.ts` 中，对外导出 `env`。新增变量时同时更新根目录 `env.example`。

| 变量名                  | 必需 | 默认值                                | 说明                                       |
| ----------------------- | ---- | ------------------------------------- | ------------------------------------------ |
| `PROMETHEUS_ENDPOINT`   | 否   | `http://192.0.2.111:9090`         | Stage Prometheus 端点                      |
| `PROMETHEUS_TIMEOUT_MS` | 否   | `5000`                                | Prometheus 请求超时时间                    |
| `CYCLOPS_LOCAL_CLUSTER_ID` | 否 | 无 | 管理集群的集群 id。设置后且有不止一个集群时，监控页面按集群查询 |
| `REDIS_URL`             | 否   | `redis://localhost:6379`              | Redis 连接串（test harness、共享 KV 操作） |
| `STARGATE_ENDPOINT`     | 否   | `https://cyclops-uat-auth.36node.com` | Stargate 服务端点                          |
| `STARGATE_API_KEY`      | 否   | `abcdefg`                             | Stargate API Key                           |
| `MQTT_BROKER_URL` / `MQTT_USERNAME` | 否 | `ws://localhost:8083/mqtt` / `cyclops` | cyclops 连 EMQX 的地址和用户名（和 agent 通信） |
| `MQTT_JWT_SECRET` | 部署功能必需 | 无 | 签 MQTT JWT 的密钥，和 EMQX 的 JWT 认证一致（ADR-0008） |
| `MQTT_TOPIC_ROOT` | 否 | `cyclops` | MQTT topic 前缀；共用 broker 的多套 cyclops（如本机的多个 worktree）各用各的 |
| `GATEWAY_AUTH_TOKEN` | 否 | 无 | gateway 回调 cyclops 校验 agent 凭证时带的 token（至少 20 位）；过渡期 EMQX 的 HTTP 回调也用它。不设置则拒绝所有回调 |
| `MQTT_PASSWORD` / `MQTT_AUTH_HOOK_TOKEN` | 否 | 无 | 弃用。前者只给过渡期 EMQX 的 HTTP 回调校验服务账号，后者是 `GATEWAY_AUTH_TOKEN` 的旧名 |
| `TEST_HARNESS_ENABLED`  | 否   | `false`                               | 节点监控 Test Harness 开关                 |

> 所有变量均提供了开发用默认值，生产环境请务必通过 `.env` 或部署平台注入真实值。

Stargate 认证接入使用 `@36node/stargate-sdk` / `@36node/next-stargate` **0.3.0**。
`CYCLOPS_AUTH_MODE=local` 保留单管理员登录，不请求 Stargate。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `CYCLOPS_ORIGIN` | `http://localhost:3000` | 浏览器访问 Cyclops 的公开 origin，含协议和端口；Stargate 模式的登录/退出校验 Origin |
| `STARGATE_NAMESPACE` | 不设置（null） | Stargate 账户空间，不是 Cyclops 部署命名空间 |
| `CYCLOPS_ADMIN_ACCOUNT_IDS` | 空字符串 | Cyclops 管理员的 Stargate accountId，逗号分隔；其余账号为普通用户 |

## 仓库凭证加密

`REGISTRY_CREDENTIAL_KEYS` 是密钥 ID 到 32 字节 base64 密钥的 JSON 映射，`REGISTRY_CREDENTIAL_ACTIVE_KEY` 指定写入密钥（默认 v1）。未设置时禁止保存或解密仓库凭证。密钥与数据库分开备份；轮换时先加入新密钥，再切换写入 ID，旧密文重加密完成前保留旧密钥。详见 [ADR-0014](../../docs/adr/0014-app-secrets-registry-credentials-and-deletion.md)。
