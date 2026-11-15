# @repo/config

运行时环境变量的唯一读取点（server-only），给 `@repo/services` 和各外部系统 client 使用。

## 环境变量

环境变量通过 `@t3-oss/env-nextjs` 进行校验，定义在 `env.ts` 中，对外导出 `env`。新增变量时同时更新根目录 `.env.example`。

| 变量名                  | 必需 | 默认值                                | 说明                                       |
| ----------------------- | ---- | ------------------------------------- | ------------------------------------------ |
| `PROMETHEUS_ENDPOINT`   | 否   | `http://192.168.198.111:9090`         | Stage Prometheus 端点                      |
| `PROMETHEUS_TIMEOUT_MS` | 否   | `5000`                                | Prometheus 请求超时时间                    |
| `REDIS_URL`             | 否   | `redis://localhost:6379`              | Redis 连接串（test harness、共享 KV 操作） |
| `STARGATE_ENDPOINT`     | 否   | `https://cyclops-uat-auth.36node.com` | Stargate 服务端点                          |
| `STARGATE_API_KEY`      | 否   | `abcdefg`                             | Stargate API Key                           |
| `STARGATE_JWT_SECRET`   | 否   | `abcdefg`                             | Stargate JWT 签名密钥                      |
| `KUBERNETES_CONTEXT`    | 否   | 无                                    | 可选，指定 kubeconfig context              |
| `KUBERNETES_KUBECONFIG_PATH` | 否 | `data/kube_config.placeholder`      | 可选，本地 / stage 调试 kubeconfig 文件路径 |
| `CYCLOPS_APP_CONFIG_PATH` | 否 | `apps/admin/data/app.config.json`     | 仅用于应用配置 seed 的文件路径，运行时应用配置读取数据库 |
| `CYCLOPS_CONTAINER_REGISTRY_CONFIG_PATH` | 否 | `data/container-registry.config.json` | Cyclops 容器仓库项目配置文件路径 |
| `TEST_HARNESS_ENABLED`  | 否   | `false`                               | 节点监控 Test Harness 开关                 |

> 所有变量均提供了开发用默认值，生产环境请务必通过 `.env` 或部署平台注入真实值。
