# @repo/services

业务服务层，封装底层 API SDK，对上层应用提供统一的业务接口。

## 环境变量

从 `@repo/config` 读取，变量清单见 [packages/config/README.md](../packages/config/README.md)。

## 模块

| 目录/文件 | 说明                                      |
| --------- | ----------------------------------------- |
| `auth/`   | 认证与权限服务（基于 `@36node/auth-sdk`） |
| `container/` | Harbor 容器仓库业务层（按容器仓库项目配置限制可见与可操作项目） |
| `health/` | 汇总 db、redis 健康检查，供 admin `/health` 使用 |
| `cyclops/node/` | Cyclops 节点监控业务层 |
| `cyclops/storage/` | Cyclops 存储监控业务层 |
| `cyclops/application/` | Cyclops 应用配置、服务状态聚合与单服务控制业务层 |

外部系统 client 在 `packages/` 下各自成包：`@repo/prometheus`（PromQL client 与 node-exporter 趋势指标）、`@repo/kubernetes`（节点列表、应用服务状态与服务控制）、`@repo/ceph`（rook-ceph 存储节点与容量趋势）、`@repo/loki`、`@repo/mqtt`。
