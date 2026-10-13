# Release Workflow

本项目使用 Release Please 做版本管理和发布。

Release Please 使用 `ubuntu-latest`，镜像构建使用 `arc-runners-haivivi-nb`，产物推送至 `harbor-sh.haivivi.cn/cyclops`。沿用 `HARBOR_USERNAME` / `HARBOR_PASSWORD` Secret 名称，凭据需具备新仓库的推送权限。runner 和控制端的迁移要求见 [CI 新集群迁移前置条件](ci.md#新集群迁移前置条件)。

## 工作原理

```text
push conventional commits 到 main
              ↓
   Release Please 创建/更新 Release PR
              ↓
        合并 Release PR
              ↓
   ├─ 创建 Git Tag (admin-v1.0.0 / runner-v1.0.0 / cluster-v1.0.0)
   ├─ 创建 GitHub Release
   ├─ 更新 CHANGELOG
   └─ 构建并推送 Docker 镜像
```

## 版本管理

项目采用独立版本号策略。

| 应用 | Tag 格式 | 产物 |
| --- | --- | --- |
| Admin | `admin-v1.0.0` | `harbor-sh.haivivi.cn/cyclops/admin:1.0.0` |
| Runner | `runner-v1.0.0` | `harbor-sh.haivivi.cn/cyclops/runner:1.0.0` |
| DB | `db-v1.0.0` | `harbor-sh.haivivi.cn/cyclops/db:1.0.0` |
| Cluster runtime | `cluster-v1.0.0` | `harbor-sh.haivivi.cn/cyclops/cluster:1.0.0` |
| MQTT Subscriber | `mqtt-subscriber-v1.0.0` | `harbor-sh.haivivi.cn/cyclops/mqtt-subscriber:1.0.0` |
| MQTT Producer | `mqtt-producer-v1.0.0` | `harbor-sh.haivivi.cn/cyclops/mqtt-producer:1.0.0` |

## Commit 规范

使用 Conventional Commits：

```text
<type>(<scope>): <description>
```

常用 scope：

- `admin`：管理后台
- `runner`：任务执行器
- `db`：Prisma/数据库工具镜像
- `cluster`：示例集群 Ansible runtime image
- `mqtt-subscriber`：MQTT 订阅器
- `mqtt-producer`：MQTT 生产器
- 不写 scope：公共包或根目录变更，可能影响多个 package

## 配置文件

| 文件 | 说明 |
| --- | --- |
| `release-please-config.json` | Release Please 配置 |
| `.release-please-manifest.json` | 当前版本清单 |
| `.github/workflows/release.yml` | Release workflow |

## 产物

发布时推送：

```text
harbor-sh.haivivi.cn/cyclops/admin:<version>
harbor-sh.haivivi.cn/cyclops/admin:latest

harbor-sh.haivivi.cn/cyclops/runner:<version>
harbor-sh.haivivi.cn/cyclops/runner:latest

harbor-sh.haivivi.cn/cyclops/db:<version>
harbor-sh.haivivi.cn/cyclops/db:latest

harbor-sh.haivivi.cn/cyclops/cluster:<version>
harbor-sh.haivivi.cn/cyclops/cluster:latest

harbor-sh.haivivi.cn/cyclops/mqtt-subscriber:<version>
harbor-sh.haivivi.cn/cyclops/mqtt-subscriber:latest

harbor-sh.haivivi.cn/cyclops/mqtt-producer:<version>
harbor-sh.haivivi.cn/cyclops/mqtt-producer:latest
```
