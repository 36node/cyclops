# 术语表

| 术语 | 含义 | 代码 / 文档 |
| --- | --- | --- |
| 应用（Application） | 一个要部署到 Kubernetes 的业务系统。配置存在数据库 `Application` 表里，是部署的前置条件 | `services/cyclops/application/`；[领域模型](./specs/current/application/product-domain-model/index.md) |
| 应用配置（ApplicationConfig） | 应用的定义：id、名称、namespace、playbook（镜像、tag、site、inventory、extraVars）、服务列表 | 同上 |
| 部署态（deployStatus） | 由 namespace 是否存在及其 phase 推导：`UNDEPLOYED` / `DEPLOYED` / `TERMINATING`。与 playbook 任务状态分开 | `services/cyclops/application/status.ts` |
| Playbook 任务 | 类型为 `ANSIBLE_PLAYBOOK_APPLY` 的异步任务，action 为 `deploy` 或 `uninstall`，状态 `PENDING → RUNNING → SUCCEEDED / ERROR`。同一应用同时只能有一个进行中的任务 | `services/task/`、`services/cyclops/application/deploy.ts` |
| Playbook / cluster 镜像 | 执行 Ansible playbook 的容器镜像。`apps/sample-app-cluster` 是样例，发版为 `cluster` 镜像 | `apps/sample-app-cluster/` |
| site / inventory | playbook 的站点剧本目录 / 目标集群（如 `z-haivivi-stage`） | [应用部署](./architecture/application/deploy.md) |
| extraVars / overrides | 部署变量定义（含默认值和是否可覆盖）/ 单次部署时覆盖可覆盖变量的值 | 同上 |
| Runner | BullMQ worker，消费部署任务并运行 cluster 镜像 | `apps/runner/` |
| CI Runner API | 给 CI/CD 用的 Bearer Token API，用来 upsert / delete 应用配置、获取 Webhook 地址。注意它和 Runner（worker）不是一回事 | [CI Runner API](./architecture/application/ci-runner-api.md) |
| Webhook（ApplicationHook） | 每个应用一个 token，对应 deploy / uninstall 两个公开 URL，外部系统无需登录即可触发部署或卸载 | [Web Hook](./architecture/application/web-hook.md) |
| 配置审计（ConfigAudit） | 应用配置的变更记录，记录操作人（如 `ci-runner`） | `services/cyclops/config-audit/` |
| Glance / 监控概览 | `/monitoring/glance` 概览页的七张卡片（告警、容量、CPU、内存、容器、节点、存储） | [概览 PromQL](./architecture/monitoring/glance/promql-mapping.md) |
| Test Harness | 测试辅助开关（`TEST_HARNESS_ENABLED`），让 QA 不改 Prometheus 数据就往节点 / 存储列表里注入虚拟数据 | [节点 Test Harness](./architecture/monitoring/node/test-harness.md) |
| 消息流（Message Stream） | 配置文件里声明的 MQTT 订阅模式；mqtt-subscriber 把消息写入 Loki，admin 从 Loki 查询展示 | [消息流](./architecture/tools/message-stream.md) |
| 容器仓库项目 | Harbor 中允许 cyclops 查看和操作的项目，由 `container-registry.config.json` 配置 | [Harbor 仓库](./architecture/resources/container/harbor-projects.md) |
| Stargate | 36node 的认证服务，admin 默认用它登录（`CYCLOPS_AUTH_MODE=stargate`），也可以用本地账号（`local`） | `apps/admin/stargate.ts`、`services/auth/` |
| AIO | admin + runner + Postgres + Redis 打进一个镜像的一体化部署形态 | [AIO](./runbooks/aio.md) |
| 镜像指纹 | CI 根据镜像输入文件计算的哈希，输入没变就复用已有镜像，不重新构建 | `tools/ci/docker-image-fingerprint.sh`、[CI](./runbooks/ci.md) |
