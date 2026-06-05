# @repo/services

业务服务层，封装底层 API SDK，对上层应用提供统一的业务接口。

## 环境变量

环境变量通过 `@t3-oss/env-nextjs` 进行校验，定义在 `env.ts` 中。

| 变量名                  | 必需 | 默认值                                | 说明                                       |
| ----------------------- | ---- | ------------------------------------- | ------------------------------------------ |
| `PROMETHEUS_ENDPOINT`   | 否   | `http://192.168.198.111:9090`         | Stage Prometheus 端点                      |
| `PROMETHEUS_TIMEOUT_MS` | 否   | `5000`                                | Prometheus 请求超时时间                    |
| `REDIS_URL`             | 否   | `redis://localhost:6379`              | Redis 连接串（test harness、共享 KV 操作） |
| `STARGATE_ENDPOINT`     | 否   | `https://auth.cyclops-uat.36node.com` | Stargate 服务端点                          |
| `STARGATE_API_KEY`      | 否   | `abcdefg`                             | Stargate API Key                           |
| `STARGATE_JWT_SECRET`   | 否   | `abcdefg`                             | Stargate JWT 签名密钥                      |
| `KUBERNETES_CONTEXT`    | 否   | 无                                    | 可选，指定 kubeconfig context              |
| `KUBERNETES_KUBECONFIG_PATH` | 否 | `data/kube_config.placeholder`      | 可选，本地 / stage 调试 kubeconfig 文件路径 |
| `CYCLOPS_APP_CONFIG_PATH` | 否 | `data/app.config.json`                | Cyclops 应用配置文件路径                   |
| `CYCLOPS_CONTAINER_REGISTRY_CONFIG_PATH` | 否 | `data/container-registry.config.json` | Cyclops 容器仓库项目配置文件路径 |
| `TEST_HARNESS_ENABLED`  | 否   | `false`                               | 节点监控 Test Harness 开关                 |

> 所有变量均提供了开发用默认值，生产环境请务必通过 `.env` 或部署平台注入真实值。

## 模块

| 目录/文件 | 说明                                      |
| --------- | ----------------------------------------- |
| `auth/`   | 认证与权限服务（基于 `@36node/auth-sdk`） |
| `prometheus/` | PromQL client 与 node-exporter 趋势指标 |
| `kubernetes/` | K8s 资源访问层（节点列表、应用服务状态与服务控制） |
| `ceph/` | rook-ceph 指标访问层（存储节点与容量趋势） |
| `container/` | Harbor 容器仓库业务层（按容器仓库项目配置限制可见与可操作项目） |
| `@repo/redis` | 共享 ioredis 客户端（test harness 等 KV 操作） |
| `cyclops/node/` | Cyclops 节点监控业务层 |
| `cyclops/storage/` | Cyclops 存储监控业务层 |
| `cyclops/application/` | Cyclops 应用配置、服务状态聚合与单服务控制业务层 |
