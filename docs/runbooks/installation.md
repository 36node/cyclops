# Cyclops 安装部署指南

> **注意（2026-12-05）**：`runner`、镜像推送任务、BullMQ 队列和控制端的 Harbor 配置已经删除（[ADR-0005](../adr/0005-no-built-in-registry.md)）。本文里提到 runner、`SHARE_PATH`、`HARBOR_*`、「资源 - 仓库」的段落是历史内容，还没有重写。admin 的「工具 - 消息」页面和 `CYCLOPS_MESSAGE_STREAM_CONFIG_PATH` 也已删除（2026-12-05），相关段落同样是历史内容；最后的参考链接里的消息流文档已不存在。

> **注意（2026-11）**：应用部署已改为「`.cyclops/` 声明 + 集群 agent」（[ADR-0002](../adr/0002-declarative-deploy-with-agents.md)、[应用部署](../architecture/deploy/overview.md)、[agent 手册](./agent.md)）。本文里关于 runner 执行 playbook、cluster 镜像、kubeconfig / vault、应用配置和 webhook 的内容描述的是已删除的旧链路，尚未改写。

本文档面向准备把 Cyclops 发布到自有 Kubernetes 集群的用户。主要内容包括运行时组件、功能依赖、必要配置、部署步骤和常见排查点。

当前仓库提供应用镜像 Dockerfile 和运行时约定，但不内置 Helm Chart 或完整 Kubernetes manifests。下面的 YAML 片段仅作为部署形态示例，实际安装时请按你的平台规范整理为 Helm、Kustomize、Argo CD 或其他发布模板。

## 运行时组件

Cyclops 生产部署通常至少包含 `admin` 和 `runner` 两个组件：

| 组件 | 是否必需 | 说明 |
| --- | --- | --- |
| `admin` | 是 | Next.js 管理后台和服务端入口，默认监听 `3000`。 |
| `runner` | 是 | BullMQ worker，执行镜像推送、应用部署、重新部署、卸载等异步任务。 |
| `mqtt-subscriber` | 按功能启用 | 启用「工具 - 消息」时必需，订阅 MQTT topic 并写入 Loki。 |
| `mqtt-producer` | 否 | 仅用于测试 MQTT 链路，生产环境不是必需组件。 |
| `packages/db` 工具镜像 | 按需 | 可用于在 CI 或 Kubernetes Job 中执行 Prisma schema 同步。 |

外部依赖按启用功能而定，常见包括 Postgres、Redis、Harbor、Prometheus、Loki、Stargate、MQTT Broker 和目标 Kubernetes 集群。

## 前置条件

部署前请确认以下基础条件已经准备好：

- Kubernetes 集群和目标 namespace。
- Cyclops 正式版对应的容器镜像已经构建并推送到镜像仓库。
- Postgres 可访问，供 Prisma 使用。
- Redis 可访问，供 BullMQ 队列使用。
- 生产环境使用 `CYCLOPS_AUTH_MODE=stargate` 时，Stargate 认证服务可访问，并提供生产环境 API Key / JWT 配置。
- 本地或单机部署使用 `CYCLOPS_AUTH_MODE=local` 时，准备 `LOCAL_USERNAME` 和 `LOCAL_PASSWORD`。
- 生产环境准备高熵 `WEBHOOK_TOKEN_ENCRYPTION_KEY`，用于加密应用 web-hook token secret。
- 生产环境登录密码传输 RSA 密钥已经生成，并以 Secret 文件或环境变量注入。
- 如需执行异步任务，`admin` 和 `runner` 使用同一个 `SHARE_PATH` 共享卷。
- 如需镜像推送或应用部署，`runner` 必须能访问 Docker daemon，例如 Docker socket 或 DinD sidecar。

Prometheus 不是安装 Cyclops 的硬性依赖，但「监控」功能依赖 Prometheus 及其中的指标。缺少对应指标时，相关卡片或页面可能显示暂无数据、部分数据或错误，不影响仓库资源、应用部署、消息工具等功能。

### 按功能划分依赖

| 功能 | 依赖 | 缺失时影响 |
| --- | --- | --- |
| 监控 | `PROMETHEUS_ENDPOINT`、Prometheus rules API、kube-state-metrics、node-exporter；如启用存储监控还需要 rook-ceph monitoring 指标。 | 监控概览、节点监控、存储监控可能为空、部分不可用或显示错误。 |
| 资源 - 仓库 | Harbor API：`HARBOR_ENDPOINT`、`HARBOR_HOST`、`HARBOR_USERNAME`、`HARBOR_PASSWORD`。镜像上传 / 推送还需要 `SHARE_PATH`、Redis、Postgres 和 `runner` Docker 访问。 | 仓库列表、镜像列表、镜像推送不可用。 |
| 应用 | Kubernetes 访问、数据库中的应用配置、Redis、Postgres、`runner` kubeconfig、Harbor 凭据、Docker 访问，以及包含 `playbooks/sites/<site>/deploy.yaml` 和 `uninstall.yaml` 的 cluster playbook 镜像。 | 应用状态、服务控制、部署、重新部署、卸载不可用或部分不可用。 |
| 工具 - 消息 | MQTT Broker、`mqtt-subscriber`、Loki、`LOKI_ENDPOINT`、`MQTT_BROKER_URL`、`MQTT_TOPICS`，以及 admin 侧 `CYCLOPS_MESSAGE_STREAM_CONFIG_PATH` 消息流配置。 | 导航栏不显示「工具」分组，或消息流列表 / 详情页无数据。 |

### 监控指标要求

「监控」功能使用 Prometheus 查询集群、节点、Pod、警报和存储数据。建议在安装前确认 Prometheus 中至少有以下指标。

节点监控依赖 kube-state-metrics 与 node-exporter：

```text
kube_node_info
kube_node_status_condition
kube_node_created
node_boot_time_seconds
node_cpu_seconds_total
node_memory_MemAvailable_bytes
node_memory_MemTotal_bytes
node_filesystem_size_bytes
node_filesystem_avail_bytes
```

监控概览额外依赖 Pod、资源和警报相关指标：

```text
kube_pod_status_phase
kube_pod_container_resource_requests
kube_pod_container_resource_limits
kube_node_status_allocatable
GET /api/v1/rules
```

存储监控和概览中的存储卡片依赖 rook-ceph mgr 指标：

```text
ceph_health_status
ceph_cluster_total_bytes
ceph_cluster_total_used_bytes
ceph_osd_metadata
ceph_osd_up
ceph_osd_in
ceph_osd_stat_bytes
ceph_osd_stat_bytes_used
```

如果你的集群不使用 rook-ceph，可以部署 Cyclops，但存储相关页面或卡片不会有完整数据。

### 监控警报要求

监控概览和报警列表 / 详情页通过 Prometheus rules API 读取警报规则：

```text
GET <PROMETHEUS_ENDPOINT>/api/v1/rules
```

安装时请确认 Prometheus 已加载警报规则，并且 `admin` 容器可以访问 `PROMETHEUS_ENDPOINT`。Cyclops 只展示 `type=alerting` 的 rules，并会排除 `severity=none` 的规则，例如 `Watchdog`、`InfoInhibitor`。

警报状态映射如下：

| Prometheus state | Cyclops 展示 |
| --- | --- |
| `firing` | 警报中 |
| `pending` | 判定中 |
| 其他 | 正常 |

详情页展示当前规则下正在触发或判定中的 alert 实例，并读取 `annotations.summary` / `annotations.description`、`alerts[].activeAt` 等字段。若 Prometheus 没有配置警报规则，或规则缺少这些 annotations，报警列表和详情页仍可打开，但内容会为空或展示不完整。

## 核心环境变量

生产环境请使用真实值覆盖开发默认值，尤其是认证、Harbor、数据库和 RSA 密钥相关配置。

| 变量 | 组件 | 说明 |
| --- | --- | --- |
| `DATABASE_URL` | `admin`、`runner`、DB Job | Postgres 连接串。 |
| `REDIS_URL` | `admin`、`runner` | BullMQ Redis 连接串。 |
| `CI_RUNNER_API_TOKEN` | `admin` | CI Runner 应用配置 API 的 Bearer token，最小长度 20；用于自动化发布流程同步应用配置。 |
| `WEBHOOK_TOKEN_ENCRYPTION_KEY` | `admin` | 应用 web-hook token secret 的加密密钥来源，最小长度 32；生产环境必须覆盖开发默认值，变更会导致已有 web-hook token 无法解密。 |
| `CYCLOPS_AUTH_MODE` | `admin` | 认证模式，支持 `stargate` / `local`，默认 `stargate`。 |
| `LOCAL_USERNAME` / `LOCAL_PASSWORD` | `admin` | `CYCLOPS_AUTH_MODE=local` 时使用的本地登录账号密码，默认 `admin` / `cyclops@36node`；生产环境务必覆盖默认密码。 |
| `STARGATE_ENDPOINT` | `admin` | Stargate 认证服务地址。 |
| `STARGATE_API_KEY` | `admin` | Stargate API Key。 |
| `STARGATE_JWT_SECRET` / `STARGATE_JWT_PUBLIC_KEY` | `admin` | JWT 校验配置，按 Stargate 签名方式选择。 |
| `PASSWORD_RSA_PRIVATE_KEY_PATH` / `PASSWORD_RSA_PUBLIC_KEY_PATH` | `admin` | 推荐用文件 Secret 注入登录密码传输密钥。 |
| `PASSWORD_RSA_PRIVATE_KEY` / `PASSWORD_RSA_PUBLIC_KEY` | `admin` | 也可直接注入 PEM 内容；生产环境不要使用开发默认密钥。 |
| `SHARE_PATH` | `admin`、`runner` | 镜像归档共享目录，默认 `/var/lib/cyclops/shared`。 |
| `UPLOAD_SIZE_LIMIT` | `admin` | 镜像上传大小限制，默认 `100mb`。 |
| `HARBOR_ENDPOINT` | `admin` | Harbor API 地址，例如 `https://harbor.example.com/api/v2.0`。 |
| `HARBOR_HOST` | `admin`、`runner` | 镜像 registry host，例如 `harbor.example.com`。 |
| `HARBOR_USERNAME` / `HARBOR_PASSWORD` | `admin`、`runner` | Harbor 访问凭据。 |
| `KUBERNETES_KUBECONFIG_PATH` | `admin`、`runner` | kubeconfig 文件路径，默认 `data/kube_config.placeholder`；`admin` 用于集群状态读取，`runner` 会复制到 cluster 容器并设置 `KUBECONFIG`。 |
| `RUNNER_ANSIBLE_VAULT_PASSWORD_FILE` | `runner` | Ansible Vault password 文件路径，默认 `data/vault_pass.placeholder`。Runner 会复制到 cluster 容器并设置 `ANSIBLE_VAULT_PASSWORD_FILE`。 |
| `CYCLOPS_APP_CONFIG_PATH` | DB seed | 仅用于一次性 `pnpm db:seed:applications` 从旧应用配置文件导入数据；admin 运行时不再读取该文件。 |
| `PROMETHEUS_ENDPOINT` | `admin` | Prometheus HTTP 地址，启用监控功能时配置。 |
| `LOKI_ENDPOINT` / `LOKI_BASIC_AUTH` | `admin`、`mqtt-subscriber` | Loki 查询和写入配置。 |
| `CYCLOPS_MESSAGE_STREAM_CONFIG_PATH` | `admin` | 消息流配置文件路径，默认 `data/message-stream.config.json`。 |
| `MQTT_BROKER_URL` | `mqtt-subscriber`、`mqtt-producer` | MQTT Broker 地址。 |
| `MQTT_USERNAME` / `MQTT_PASSWORD` / `MQTT_CLIENT_ID` | `mqtt-subscriber`、`mqtt-producer` | 可选 MQTT 认证与客户端配置；如同一环境部署多个 MQTT 客户端，建议显式设置不同的 `MQTT_CLIENT_ID`。 |
| `MQTT_TOPICS` | `mqtt-subscriber` | 以 `;` 分隔的 MQTT 订阅模式列表，例如 `topic-test/+/123;devices/#`。必须与消息流配置中的 `streams[].topic` 保持一致。 |
| `MQTT_TOPIC` / `MQTT_PAYLOAD` / `MQTT_INTERVAL_MS` | `mqtt-producer` | 可选测试发布配置；生产环境通常不部署 `mqtt-producer`。 |
| `KUBE_NAMESPACE` | `admin`、`mqtt-subscriber`、`mqtt-producer` | 用于 Loki 查询过滤、日志 label 和测试消息字段，默认 `cyclops`。 |
| `KUBE_SERVICE` | `mqtt-subscriber`、`mqtt-producer` | `mqtt-subscriber` 用作 Loki `app` label；`mqtt-producer` 用于默认 topic 和测试消息中的 `producer.service` 字段。 |
| `KUBE_INSTANCE` | `mqtt-producer` | producer 实例标识，用于默认 topic 和测试消息中的 `producer.instance` 字段。 |

### 认证模式

Cyclops 支持 `stargate` 和 `local` 两种认证模式。未显式配置时默认使用 `stargate`，保持现有生产行为：登录请求调用 Stargate，后续 session 使用 Stargate JWT 配置校验，并继续依赖 `STARGATE_ENDPOINT`、`STARGATE_API_KEY`、`STARGATE_JWT_SECRET` 或 `STARGATE_JWT_PUBLIC_KEY`。

本地或离线环境只需把认证模式切到 `local`：

```bash
CYCLOPS_AUTH_MODE=local
# 以下两项可选，默认 admin / cyclops@36node，生产环境务必覆盖默认密码
LOCAL_USERNAME=admin
LOCAL_PASSWORD=replace-me
```

`local` 模式不会调用 Stargate。用户仍访问原登录页，并输入 `LOCAL_USERNAME` / `LOCAL_PASSWORD` 配置的账号密码；未显式配置时使用默认值 `admin` / `cyclops@36node`，**生产环境请务必覆盖默认密码**。登录成功后，Cyclops 会使用账号密码派生出的本地签名密钥签发 session；相同账号密码在重启后可以校验旧 session，修改 `LOCAL_PASSWORD` 会让旧 session 立即失效。session 过期后需要重新登录。

`local` 模式面向单机或简单部署场景，提供一个本地管理员账号访问受保护页面和 API。依赖 Stargate 作为数据源的用户、命名空间、角色管理能力在离线环境中不可用。

## 安装步骤

### 1. 准备 namespace 和 Secret

创建 Cyclops 所在 namespace，并准备数据库、Redis、Harbor、认证和 RSA 密钥等 Secret。

```yaml
apiVersion: v1
kind: Secret
metadata:
  name: cyclops-env
  namespace: cyclops
type: Opaque
stringData:
  DATABASE_URL: postgresql://user:password@postgres.example.com:5432/cyclops?schema=public
  REDIS_URL: redis://redis.example.com:6379
  CI_RUNNER_API_TOKEN: replace-with-at-least-20-chars
  WEBHOOK_TOKEN_ENCRYPTION_KEY: replace-with-at-least-32-random-chars
  STARGATE_ENDPOINT: https://auth.example.com
  STARGATE_API_KEY: replace-me
  STARGATE_JWT_SECRET: replace-me
  HARBOR_ENDPOINT: https://harbor.example.com/api/v2.0
  HARBOR_HOST: harbor.example.com
  HARBOR_USERNAME: robot$example
  HARBOR_PASSWORD: replace-me
```

如果是本地或单机部署，不接入 Stargate，可以把认证部分改为：

```yaml
apiVersion: v1
kind: Secret
metadata:
  name: cyclops-env
  namespace: cyclops
type: Opaque
stringData:
  DATABASE_URL: postgresql://user:password@postgres.example.com:5432/cyclops?schema=public
  REDIS_URL: redis://redis.example.com:6379
  CI_RUNNER_API_TOKEN: replace-with-at-least-20-chars
  WEBHOOK_TOKEN_ENCRYPTION_KEY: replace-with-at-least-32-random-chars
  CYCLOPS_AUTH_MODE: local
  LOCAL_USERNAME: admin
  LOCAL_PASSWORD: replace-me
  HARBOR_ENDPOINT: https://harbor.example.com/api/v2.0
  HARBOR_HOST: harbor.example.com
  HARBOR_USERNAME: robot$example
  HARBOR_PASSWORD: replace-me
```

登录密码传输 RSA 密钥建议用文件挂载：

```yaml
apiVersion: v1
kind: Secret
metadata:
  name: cyclops-password-rsa
  namespace: cyclops
type: Opaque
stringData:
  password_rsa_private_key.pem: |
    -----BEGIN PRIVATE KEY-----
    ...
    -----END PRIVATE KEY-----
  password_rsa_public_key.pem: |
    -----BEGIN PUBLIC KEY-----
    ...
    -----END PUBLIC KEY-----
```

`admin` 和 `runner` 默认使用镜像内置的 `data/kube_config.placeholder`。需要访问真实集群时，准备 kubeconfig Secret，并通过 `KUBERNETES_KUBECONFIG_PATH` 指向挂载后的文件。

如果 Cyclops 只需要部署业务应用，推荐先用仓库内脚本创建受限 deployer 账号。该账号允许读取集群资源，并允许在除 `cyclops`、`cyclops-deployer-system` 之外的 namespace 中执行部署所需的写操作；`ValidatingAdmissionPolicy` 会拒绝它修改 Cyclops 自身运行 namespace 和 deployer 系统 namespace。其他 `cyclops-` 前缀的业务 namespace，例如 `cyclops-uat`，仍然允许部署。

下面的步骤需要先使用集群管理员 kubeconfig 执行：

```bash
kubectl apply -f infra/k8s/cyclops-deployer.yaml
bash infra/k8s/cyclops-kubeconfig.sh
```

生成的 kubeconfig 文件为 `cyclops-deployer.kubeconfig`。把它写入 Cyclops 所在 namespace 的 Secret：

```bash
kubectl create secret generic cyclops-kubeconfig \
  --namespace cyclops \
  --from-file=kubeconfig=cyclops-deployer.kubeconfig \
  --dry-run=client -o yaml | kubectl apply -f -
```

如果你已经有自己的受限 kubeconfig，也可以直接按下面的结构创建 Secret：

```yaml
apiVersion: v1
kind: Secret
metadata:
  name: cyclops-kubeconfig
  namespace: cyclops
type: Opaque
stringData:
  kubeconfig: |
    apiVersion: v1
    kind: Config
    ...
```

### 2. 同步数据库 schema

首次部署或升级后，需要同步 Prisma schema。仓库内 `pnpm db:migrate` 当前等同于 `prisma db push`。

在 CI 或运维环境中可以执行：

```bash
DATABASE_URL='postgresql://user:password@postgres.example.com:5432/cyclops?schema=public' pnpm db:migrate
```

如果通过 Kubernetes Job 执行，可以使用基于 `packages/db/Dockerfile` 构建的工具镜像，并在 Job 中注入 `DATABASE_URL`。

### 3. 部署 admin

`admin` 镜像依赖构建产物中的 Next.js standalone 输出。容器默认监听 `3000`，建议：

- readinessProbe 使用 `/health`，依赖异常时从流量中摘除。
- livenessProbe 使用 `/hello`，避免依赖短暂异常导致容器反复重启。
- 挂载 RSA 密钥 Secret。
- 挂载共享卷到 `SHARE_PATH`，用于镜像上传后让 `runner` 读取。
- 应用配置运行时来自数据库；首次部署或升级时使用 seed 脚本把配置导入 DB。

示例片段：

```yaml
containers:
  - name: admin
    image: harbor.example.com/cyclops/admin:<version>
    ports:
      - containerPort: 3000
    envFrom:
      - secretRef:
          name: cyclops-env
    env:
      - name: PASSWORD_RSA_PRIVATE_KEY_PATH
        value: /etc/cyclops/password-rsa/password_rsa_private_key.pem
      - name: PASSWORD_RSA_PUBLIC_KEY_PATH
        value: /etc/cyclops/password-rsa/password_rsa_public_key.pem
      - name: SHARE_PATH
        value: /var/lib/cyclops/shared
    readinessProbe:
      httpGet:
        path: /health
        port: 3000
    livenessProbe:
      httpGet:
        path: /hello
        port: 3000
    volumeMounts:
      - name: password-rsa
        mountPath: /etc/cyclops/password-rsa
        readOnly: true
      - name: cyclops-shared
        mountPath: /var/lib/cyclops/shared
```

### 4. 部署 runner

`runner` 消费 Redis 中的 BullMQ 任务，并通过 Docker 执行镜像推送和应用 playbook。它需要：

- `DATABASE_URL` 和 `REDIS_URL`。
- Harbor 凭据，用于 `docker login`、`docker pull` 和 `docker push`。
- 与 `admin` 相同的 `SHARE_PATH` 共享卷。
- 可访问 Docker daemon。
- 可读 kubeconfig Secret。

`runner` 和 `admin` 使用同一个 kubeconfig 路径配置。`runner` 查找 kubeconfig 的优先级如下：

```text
KUBERNETES_KUBECONFIG_PATH
→ data/kube_config.placeholder
```

执行应用 playbook 时，`runner` 会先创建 cluster 容器，再用 `docker cp` 把选中的 kubeconfig 复制到容器内的 `/tmp/cyclops-kubeconfig`，并设置 `KUBECONFIG=/tmp/cyclops-kubeconfig`。cluster 镜像不会读取 `KUBECONFIG_SOURCE`，也不会自行复制 kubeconfig。

示例片段：

```yaml
containers:
  - name: runner
    image: harbor.example.com/cyclops/runner:<version>
    envFrom:
      - secretRef:
          name: cyclops-env
    env:
      - name: SHARE_PATH
        value: /var/lib/cyclops/shared
      - name: KUBERNETES_KUBECONFIG_PATH
        value: /run/secrets/cyclops-kubeconfig/kubeconfig
    volumeMounts:
      - name: cyclops-shared
        mountPath: /var/lib/cyclops/shared
      - name: cyclops-kubeconfig
        mountPath: /run/secrets/cyclops-kubeconfig
        readOnly: true
      - name: docker-sock
        mountPath: /var/run/docker.sock
volumes:
  - name: docker-sock
    hostPath:
      path: /var/run/docker.sock
      type: Socket
```

如果使用 DinD sidecar，请确保 `runner` 容器中的 Docker CLI 能连接到该 daemon。应用部署时，`runner` 会先 `docker create` cluster playbook 容器，再用 `docker cp` 把 kubeconfig 复制到 playbook 容器内，因此 kubeconfig 只需要在 `runner` 容器内可读。

### 5. Seed 应用列表

`admin` 运行时读取数据库 `Application` 表。首次部署或升级时，可以通过 `pnpm db:seed:applications` 从旧配置文件导入应用列表；导入后可在「设置 / 应用设置」页面维护。该页面的列表数据一次性读取数据库后在前端分页，表格上方提供名称搜索、站点剧本目录筛选、刷新、列显示控制和「新增应用配置」入口。

最小结构示例：

```json
{
  "applications": [
    {
      "id": "sample-app-prod",
      "namespace": "sample-app-prod",
      "name": "Sample App",
      "playbook": {
        "image": "harbor.example.com/cyclops/cluster",
        "inventory": "prod",
        "tag": "v1.0.0",
        "site": "sample-app",
        "extraVars": {
          "deploy": {
            "default": "prod",
            "overridable": false
          }
        }
      },
      "services": [
        {
          "type": "Deployment",
          "name": "sample-app"
        }
      ]
    }
  ]
}
```

导入示例：

```bash
DATABASE_URL='postgresql://user:password@postgres.example.com:5432/cyclops?schema=public' \
CYCLOPS_APP_CONFIG_PATH=/path/to/app.config.json \
pnpm db:seed:applications
```

部署任务会执行以下 playbook 路径：

```text
playbooks/sites/<site>/deploy.yaml
playbooks/sites/<site>/uninstall.yaml
```

`inventory` 会被传给 playbook 镜像中的 `inventories/<inventory>`。

### 6. 工具 - 消息

「工具 - 消息」展示 MQTT 消息流采集状态。启用时需要部署 `mqtt-subscriber`，并让 `admin` 和 `mqtt-subscriber` 访问同一个 Loki。

数据流如下：

```text
MQTT Broker
→ mqtt-subscriber 订阅 MQTT_TOPICS
→ Loki 写入 {topic, namespace, app, level} stream label
→ admin 读取 message-stream.config.json 并查询 Loki
```

`mqtt-subscriber` 的 `MQTT_TOPICS` 决定实际订阅哪些 topic pattern；`admin` 的 `message-stream.config.json` 决定页面展示哪些消息流以及详情页字段。两处的 topic pattern 必须一致，否则 subscriber 已写入的数据不会被对应页面查询到。

消息流配置示例：

```json
{
  "streams": [
    {
      "id": "example",
      "topic": "topic-test/+/123",
      "name": "消息流示例",
      "keyFields": [
        { "label": "业务 ID", "path": "id", "searchable": true },
        { "label": "状态", "path": "status", "searchable": true }
      ],
      "summaryFields": ["type", "message"]
    }
  ]
}
```

在 `admin` 中挂载该文件，并设置 `CYCLOPS_MESSAGE_STREAM_CONFIG_PATH`：

```yaml
containers:
  - name: admin
    env:
      - name: CYCLOPS_MESSAGE_STREAM_CONFIG_PATH
        value: /etc/cyclops/message-stream.config.json
    volumeMounts:
      - name: message-stream-config
        mountPath: /etc/cyclops/message-stream.config.json
        subPath: message-stream.config.json
        readOnly: true
volumes:
  - name: message-stream-config
    configMap:
      name: cyclops-message-stream-config
```

`mqtt-subscriber` 示例片段：

```yaml
containers:
  - name: mqtt-subscriber
    image: harbor.example.com/cyclops/mqtt-subscriber:<version>
    envFrom:
      - secretRef:
          name: cyclops-env
    env:
      - name: MQTT_TOPICS
        value: topic-test/+/123
      - name: KUBE_NAMESPACE
        valueFrom:
          fieldRef:
            fieldPath: metadata.namespace
      - name: KUBE_SERVICE
        value: mqtt-subscriber
```

`mqtt-subscriber` 接收到消息后会把 payload 当作 JSON 解析并写入 Loki；如果 payload 不是合法 JSON，本条消息会记录错误并跳过写入。Loki log line 包含 `id`、实际命中的 `source` topic、`collectedAt` 和解析后的 `data`。

`mqtt-producer` 只用于测试链路，可按需单独部署。它会周期性向 `MQTT_TOPIC` 发布 JSON payload；未配置 `MQTT_TOPIC` 时默认发布到 `cyclops-test/heartbeat/<namespace>/<service>/<instance>`。

## 发布后验证

完成部署后建议按以下顺序验证：

1. 访问 `admin`，确认登录流程可用。
2. 打开「监控」页面，确认 Prometheus 可访问；如果只启用了部分 exporter，确认页面降级符合预期。
3. 打开「资源 - 仓库」，确认 Harbor 项目和仓库可查询。
4. 上传一个测试镜像归档，确认 `admin` 写入 `SHARE_PATH` 后 `runner` 能读取并推送。
5. 打开「设置 / 应用设置」，确认应用配置已 seed 到数据库，并检查名称搜索、站点剧本目录筛选和「新增应用配置」入口可用；再打开「应用」，确认左侧应用列表来自数据库。
6. 对测试应用执行部署 / 重新部署 / 卸载，确认任务状态从 `PENDING` 到 `RUNNING` 再到 `SUCCEEDED`。
7. 启用「工具 - 消息」时，向能匹配 `MQTT_TOPICS` 订阅模式的实际 topic 发布一条合法 JSON 消息，确认 `mqtt-subscriber` 日志显示收到消息，Loki 中存在对应 `{topic="<订阅模式>",namespace="<namespace>"}` 记录，admin 导航栏出现「工具」分组，消息流列表能看到最新消息，并且点击消息流名称可进入详情页。

## 常见问题

### 监控页面没有数据

先确认 `PROMETHEUS_ENDPOINT` 能从 `admin` 容器访问，再检查对应功能所需指标是否存在。节点页面依赖 kube-state-metrics 和 node-exporter；存储页面依赖 rook-ceph mgr 指标。如果某类指标不存在，只会影响对应监控页面或卡片。

### runner 提示 kubeconfig 不存在或不可读

检查 Secret 是否挂载到 `runner` 容器，并确认实际路径符合以下优先级：

```text
KUBERNETES_KUBECONFIG_PATH
→ data/kube_config.placeholder
```

如果设置了 `KUBERNETES_KUBECONFIG_PATH`，请确保该文件在 `runner` 容器内可读。未设置时会使用镜像内置的 `data/kube_config.placeholder`；cluster 容器会收到复制后的 `/tmp/cyclops-kubeconfig` 并通过 `KUBECONFIG` 使用。

### 镜像推送或应用部署无法执行 Docker 命令

确认 `runner` 容器中的 Docker CLI 能访问 Docker daemon。使用宿主机 Docker socket 时，还需要处理 `/var/run/docker.sock` 的权限；使用 DinD sidecar 时，确认 Docker 相关环境变量或 socket 挂载指向正确 daemon。

### Harbor 登录失败

检查 `HARBOR_HOST` 是否与镜像地址的 registry host 一致，并确认 `HARBOR_USERNAME`、`HARBOR_PASSWORD` 已注入 `runner`。如果 playbook 镜像在私有仓库，部署应用前 `runner` 必须能 `docker pull <image>:<tag>`。

如果应用配置了 `playbook.externalHelmChart.registry`，runner 还会在 playbook 容器内执行 `helm registry login`。此时需要确认 cluster/playbook 镜像内包含 Helm CLI，且同一组 `HARBOR_USERNAME`、`HARBOR_PASSWORD` 对该 Helm OCI registry 有拉取权限。

### 工具 - 消息不显示

先确认 `admin` 可以读取 `CYCLOPS_MESSAGE_STREAM_CONFIG_PATH` 指向的配置文件，且其中 `streams` 至少有一条记录。导航栏只会在消息流配置非空时显示「工具」分组。

如果页面显示但没有消息，检查：

- `mqtt-subscriber` 是否已部署并连接到 `MQTT_BROKER_URL`。
- `MQTT_TOPICS` 是否非空，并与 `message-stream.config.json` 中的 `streams[].topic` 完全一致。
- MQTT payload 是否为合法 JSON；非法 JSON 不会写入 Loki。
- `LOKI_ENDPOINT` 是否同时对 `admin` 和 `mqtt-subscriber` 可访问。
- `KUBE_NAMESPACE` 是否一致；admin 查询时会按 namespace 过滤 Loki label。

## 相关文档

- [监控概览 PromQL 映射](../architecture/monitoring/glance/promql-mapping.md)
- [节点监控 PromQL 映射](../architecture/monitoring/node/promql-mapping.md)
- [存储监控 PromQL 映射](../architecture/monitoring/storage/promql-mapping.md)
- [Prometheus 报警列表页、详情页开发文档](../architecture/monitoring/prometheus-alert-rules.md)
- [应用部署](../architecture/deploy/overview.md)
- [安装和管理 agent](./agent.md)
