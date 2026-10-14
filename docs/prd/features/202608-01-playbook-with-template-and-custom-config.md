# 202608-01 各个项目使用共享模版+自定义配置，合成 ansible playbook 进行部署/卸载

## 概述

### 背景

当前 Cyclops 应用部署采用 **site 模式**：各项目共用同一个 cluster 镜像，镜像内按 `playbooks/sites/<site>/` 存放每个项目的完整 deploy/uninstall playbook 及 vars。项目若要调整 DNS、Helm Chart 参数等自定义配置，必须修改共享 cluster 代码仓库并重新构建镜像，耦合度高、迭代成本高。

### 目标

新增 **template 模式**部署类型：

1. **cluster 镜像**在 `playbooks/sites/general/` 维护固定 deploy/uninstall playbook（支持 DNS 配置、Helm Chart 部署等通用 task 结构），不再为每个项目维护独立 site 目录。
2. **各项目代码库**在 **`deploy/`** 目录（推荐）自行管理 **`preview.yaml`** 与 **加密后的 secrets 文件**（Git at-rest 方案项目自选；见参考示例）：preview 含 Helm/DNS 配置；敏感项以占位符引用，真实值加密存于 secrets 文件；可与现有 **`deploy/helm-chart/`** 并列。
3. **CI/CD** 解密项目 at-rest secrets → 用**传输密钥**重新加密 → 通过 Cyclops API 提交 `previewYaml`、`overrides` 与加密后的 `secrets`。
4. **Cyclops** 解密 secrets（传输层）→ 校验 → **re-encrypt 落库**；校验 preview 结构、转换 staging `vars.yaml`、校验 overrides；**Runner** 从 Task 解密 secrets 并合并进 staging vars 后执行 playbook。

项目仓库不直接维护 Ansible 用的 `vars.yaml`；`preview.yaml` 是项目侧非敏感配置源；secrets 文件是项目侧密钥源（at-rest 格式 Cyclops 不感知）；Cyclops 合成层负责转换为 Runner staging 所需的 `vars.yaml`。

### 非目标

- 不改变 site 模式现有行为；已有应用无需迁移即可继续运行。
- 不在 Admin UI 提供 playbook / vars / **secrets** 编辑或展示能力（密钥经项目自选 at-rest 方案存项目仓或 CI 密钥库、CI 桥接提交、加密存于 Task 快照）。
- Cyclops / Runner **不**解密项目仓 at-rest 密文（无论 Ansible Vault、SOPS 或自定义格式）；桥接仅在 CI。

### 端到端流程

`preview.yaml` / `overrides` 与 **secrets** 走不同通道；secrets 经 **at-rest 解密（CI）→ 传输加密 → 落库（Task）→ Runner 合并 staging vars** 四段处理，全程不在 UI / 日志 / 可被检索的 Git 路径明文暴露。

```mermaid
sequenceDiagram
  participant Git as 项目Git仓库
  participant ProjectCI as 项目CI_CD
  participant CyclopsAPI as Cyclops_API
  participant Cyclops as Cyclops_变量校验层
  participant Runner as Runner
  participant Cluster as Cluster镜像

  Note over Git,Cluster: secrets：at-rest 密文 → 传输加密 → 落库存储 → Runner 合并 vars

  ProjectCI->>Git: checkout deploy/preview.yaml<br/>+ deploy/secrets 密文文件
  ProjectCI->>ProjectCI: deploy/preview.yaml → previewYaml + overrides

  rect rgb(240, 248, 255)
    Note over ProjectCI: secrets 处理（仅 CI 内存明文）
    ProjectCI->>ProjectCI: decryptAtRestSecrets()<br/>示例：secrets-crypto.ts decrypt
    ProjectCI->>ProjectCI: 逐 key AES-GCM 加密<br/>DEPLOY_SECRETS_TRANSPORT_KEY
  end

  ProjectCI->>CyclopsAPI: PUT 应用配置 template 模式
  ProjectCI->>CyclopsAPI: POST deploy Webhook<br/>previewYaml + overrides<br/>secretsEncoding=aes-gcm-v1 + encryptedSecrets

  CyclopsAPI->>Cyclops: 创建 PlaybookTask

  rect rgb(255, 248, 240)
    Note over Cyclops: secrets 处理（传输解密 → 落库加密）
    Cyclops->>Cyclops: 解密 secrets（传输层）
    Cyclops->>Cyclops: 校验 secretKeys；禁止 overrides 含 secret key
    Cyclops->>Cyclops: re-encrypt secrets → Task.parameters（落库层）
  end

  Cyclops->>Cyclops: previewYaml → staging vars.yaml（占位符结构，无 secrets 明文）
  Cyclops->>Runner: staging vars + overrides + 落库 encryptedSecrets

  rect rgb(240, 255, 240)
    Note over Runner: secrets 处理（落库解密 → 合并 vars）
    Runner->>Runner: 解密 secrets（DEPLOY_SECRETS_STORAGE_KEY）
    Runner->>Runner: 合并进 staging vars.yaml<br/>vars_files 加载，不经 extra-vars
  end

  Runner->>Cluster: docker run cluster 镜像
  Runner->>Runner: ansible-playbook general/deploy.yaml<br/>-i inventory --extra-vars overrides

  Note over Git,Cluster: 卸载：复用上次 deploy 落库 secrets 快照，不接受新 secrets<br/>HTTPS body / CI 日志 / UI / TaskLog 均无明文 secrets
```

---

## 模型与兼容范围

### 部署类型（playbook.mode）

| 模式 | 说明 | playbook 来源 | vars 来源 |
| --- | --- | --- | --- |
| `site`（现有） | 按 site 目录执行预置 playbook | `playbooks/sites/<site>/{deploy,uninstall}.yaml` | cluster 内 `vars.yaml` + 可选 extra-vars 覆盖 |
| `template`（新增） | 固定 general playbook + staging vars | `playbooks/sites/general/{deploy,uninstall}.yaml` | **previewYaml** → staging vars；**overrides** → extra-vars；**secrets** → CI 传输加密 → Cyclops 落库加密 → Runner 解密合并；inventory 加载共享变量 |

应用配置通过 `playbook.mode` 区分；缺省为 `site`，保证向后兼容。

### `site` 字段的双语义

`playbook.site` 在两种模式下**字段名不变、语义不同**：

| `mode` | `site` 语义 | 是否参与 playbook 路径 |
| --- | --- | --- |
| `site`（默认） | cluster 内真实站点目录名 | 是，拼为 `playbooks/sites/<site>/{deploy,uninstall}.yaml` |
| `template` | **虚拟分组名**，仅用于 Admin UI 列表筛选与展示 | 否；playbook 固定为 `playbooks/sites/general/` |

template 模式下，`site` 不要求对应 cluster 镜像内的 `playbooks/sites/<site>/` 目录。各项目可自由命名虚拟分组（如 `my-app`、`payment-service`），在应用设置列表中按「站点 / 分组」列筛选。

Admin UI 调整：

- 列表列名由「站点剧本目录」改为「站点 / 分组」。
- template 模式行可展示模式标识（如 `template · my-app`），避免用户误以为存在对应 site 目录。

配置示例（template 模式）：

```json
{
  "id": "my-app-prod",
  "name": "My App Prod",
  "namespace": "my-app-prod",
  "playbook": {
    "mode": "template",
    "site": "my-app",
    "image": "harbor.example.com/cyclops/cluster",
    "tag": "main",
    "inventory": "z-haivivi-stage",
    "template": {
      "sitePath": "general",
      "schema": "general-v1"
    }
  },
  "services": [{ "name": "my-app-api", "type": "Deployment" }]
}
```

### 应用配置扩展（template 模式）

在现有 `ApplicationConfig.playbook` 上扩展：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `mode` | template 模式必填 | 固定为 `template` |
| `site` | 是 | **虚拟分组名**；用于列表筛选，不参与 playbook 路径 |
| `image` / `tag` | 是 | cluster 镜像，内含 `playbooks/sites/general/` |
| `inventory` | 是 | 目标集群 inventory |
| `template` | 是 | 模版引用（见下表） |
| `externalHelmChart` | 否 | 外部 Helm OCI registry，行为与 site 模式一致 |

`template` 对象：

| 字段 | 说明 |
| --- | --- |
| `sitePath` | 固定 playbook 所在 site 目录，默认 `general`；拼为 `playbooks/sites/<sitePath>/{deploy,uninstall}.yaml` |
| `schema` | previewYaml 结构校验标识；对应 cluster 内 schema（如 `playbooks/sites/general/preview.schema.json`） |
| `overridableKeys` | 可选；允许 overrides 覆盖的模版变量名；**不得**包含 secretKeys |
| `secretKeys` | 可选；允许 secrets 通道提交的 key 列表；未配置时从 schema 中 `x-secret: true` 推导 |

### general 共享 playbook

cluster 镜像内 `playbooks/sites/general/` 提供：

| 文件 | 说明 |
| --- | --- |
| `deploy.yaml` | 固定 deploy task 结构；`vars_files: - vars.yaml`（staging 目录内，由 preview 转换生成） |
| `uninstall.yaml` | 固定 uninstall task 结构；同上 |
| `preview.schema.json` | previewYaml 结构校验（含 `vars` 与 `dns` 段） |

general playbook 引用 staging `vars.yaml` 中的变量（如 `app_values`、`app_dns_records`），task 结构由 cluster 控制。

约定至少支持：

- **DNS 配置**：根据 `app_dns_records` 等变量创建/更新/删除 DNS 记录。
- **Helm Chart 部署**：根据 `app_chart_ref`、`app_values` 等执行 `kubernetes.core.helm`。

### 变量模型与安全约束（preview + overrides + secrets）

template 模式下变量分四层，**各走各的通道，Cyclops 不合并 inventory 变量**：

| 层级 | 来源 | 加载方式 | 内容示例 |
| --- | --- | --- | --- |
| **共享变量** | `inventories/<inventory>/group_vars/` 等 | `-i inventories/<inventory>` 自动加载 | `deploy`、`cluster_domain` |
| **项目配置（previewYaml）** | 项目 **`preview.yaml`**（无真实密码） | 转换为 staging `vars.yaml`，`vars_files` 加载 | `vars` 段、Helm 结构；`dns` 段 |
| **模版变量覆盖（overrides）** | CI 可选提交 | `--extra-vars`（扁平 string map） | `app_image_tag`、`app_replica_count` |
| **密钥（secrets）** | 项目 **`deploy/` 下 secrets 密文文件**（at-rest，格式不限）→ CI B1 加密提交 | Cyclops 解密 → re-encrypt 存 Task；Runner 解密后合并进 staging vars | `db_password`、`api_token` |

#### preview.yaml（项目配置源，非 vars.yaml）

项目仓库在 **`deploy/`**（推荐）维护 **`preview.yaml`**，**不**直接维护 Ansible 用的 `vars.yaml`。preview 分两段：

| 段 | 说明 |
| --- | --- |
| `vars` | 与原 vars.yaml 等价：适配 Helm Chart 的嵌套结构，可含 Ansible 模版变量 |
| `dns` | 额外 DNS 配置：记录列表、域名、目标等（结构由 schema 定义） |

示例：

```yaml
# deploy/preview.yaml（不含真实密码）
vars:
  app_chart_ref: "oci://registry.example.com/charts/my-app"
  app_values:
    replicaCount: "{{ app_replica_count | default('1') | int }}"
    image:
      tag: "{{ app_image_tag | default('main') }}"
    database:
      password: "{{ db_password }}"   # 占位，真实值由 secrets 通道注入

dns:
  records:
    - host: "{{ app_dns_host | default('api.example.com') }}"
      type: CNAME
      value: "{{ app_dns_target | default('ingress.example.com') }}"
```

| 属性 | 说明 |
| --- | --- |
| 项目侧文件名 | 固定为 `preview.yaml`；**禁止**提交真实密码；敏感项用 `{{ app_secret_key }}` 占位 |
| API 提交 | `previewYaml` 字符串；按 `preview.schema.json` 校验 |
| 密码 | **不**写入 previewYaml；真实值存于 **secrets 密文文件**（或 CI 密钥库）；经 CI at-rest 解密后 B1 加密提交（见下节） |

#### preview → vars.yaml 转换（Cyclops 合成层）

```text
preview.yaml          Cyclops 转换              staging/vars.yaml
├── vars.*      ──►    merge vars 段        ──►   app_chart_ref, app_values, ...
└── dns.*       ──►    map 为 playbook 变量 ──►   app_dns_records, ...
```

Runner **只接收**转换后的 vars 用于 staging；general playbook 仍通过 `vars_files: - vars.yaml` 加载。

#### overrides（覆盖 preview 中的非敏感模版变量）

与 **secrets 分离**；不得通过 overrides 传递密码。

```json
{
  "previewYaml": "...",
  "overrides": {
    "app_image_tag": "abc123",
    "app_replica_count": "2"
  },
  "secretsEncoding": "aes-gcm-v1",
  "secrets": {
    "db_password": {
      "nonce": "base64...",
      "ciphertext": "base64...",
      "tag": "base64..."
    },
    "api_token": {
      "nonce": "base64...",
      "ciphertext": "base64...",
      "tag": "base64..."
    }
  }
}
```

| 属性 | 说明 |
| --- | --- |
| 用途 | 仅覆盖 preview 中非敏感的 `{{ variable }}` |
| 格式 | 扁平 `Record<string, string>` |
| 校验 | key ∈ overridableKeys；key ∉ secretKeys；key ∉ reservedKeys |
| 卸载 | 复用上次 deploy 的 overrides 快照 |

#### secrets（密钥双通道 + 传输加密）

部署所需密码、Token 等敏感项**仅**经 `secrets` 提交，与 preview / overrides **严格分离**。CI **必须**在本地用共享传输密钥加密后再提交；Cyclops **不得**接受明文 secrets（`secretsEncoding` 缺省或 `plain` 时返回 `400 APPLICATION_SECRET_PLAINTEXT_NOT_ALLOWED`）。

##### 双层加密

| 层级 | 密钥 | 时机 | 说明 |
| --- | --- | --- | --- |
| **传输层** | `DEPLOY_SECRETS_TRANSPORT_KEY`（CI 与 Cyclops 共享） | CI 加密 → Cyclops 解密 | 保护 HTTPS body、CI 日志、网关 access log |
| **落库层** | `DEPLOY_SECRETS_STORAGE_KEY`（仅 Cyclops/Runner；可与 `WEBHOOK_TOKEN_ENCRYPTION_KEY` 分离） | Cyclops re-encrypt → Runner 解密 | Task.parameters 持久化；卸载复用 |

两层均使用 **AES-256-GCM**；AAD 绑定 `applicationId`（传输层可附加 `key` 名防串用）。算法与 [ApplicationHook crypto](../../../packages/services/cyclops/application-hook/crypto.ts) 同类，但密钥独立。

##### 传输密文格式（`secretsEncoding: aes-gcm-v1`）

每个 secret value 为对象（**非**明文字符串）：

| 字段 | 说明 |
| --- | --- |
| `nonce` | 12 字节随机数，Base64 |
| `ciphertext` | 密文，Base64 |
| `tag` | GCM auth tag，Base64 |

CI 侧加密伪代码：

```text
cipher = AES-256-GCM(DEPLOY_SECRETS_TRANSPORT_KEY, nonce)
cipher.setAAD(applicationId + ":" + secretKey)
ciphertext, tag = cipher.encrypt(plaintext)
```

Cyclops 收到后：逐 key 解密 → 校验 secretKeys → **立即 re-encrypt（落库层）** → 明文仅存在于进程内存，不写入日志。

##### 密钥分发

| 角色 | 持有密钥 | 来源 |
| --- | --- | --- |
| CI/CD | `DEPLOY_SECRETS_TRANSPORT_KEY`（必需）+ 项目 at-rest 密钥（可选，取决于自选方案；示例为 `DEPLOY_SECRETS_LOCAL_KEY`） | CI 密钥库 / GitLab CI protected variable |
| Cyclops | 传输密钥 + 落库密钥 | 环境变量 / K8s Secret |
| Runner | 落库密钥 | 与 Cyclops 相同 env（或内网 secret 下发） |

传输密钥**轮换**：密文可带可选 `keyId`（后续版本）；轮换窗口内 Cyclops 接受多把传输密钥。

##### 通用约束（与通道分离方案一致）

| 属性 | 说明 |
| --- | --- |
| 仓库 | `preview.yaml` 仅占位符；真实值在 **secrets 密文文件**（可提交 Git）或 **gitignore 明文 + CI 密钥库**；**禁止**明文密码写入 preview 或可被检索的 Git 路径 |
| schema | `preview.schema.json` 对 secret 字段标记 `x-secret: true` |
| 禁止 overrides | secret key **不得**出现在 `overrides` → `400 APPLICATION_VARIABLE_NOT_OVERRIDABLE` |
| 禁止覆盖 | secret key 不得 ∈ reservedKeys |
| 界面 | **不在**应用设置、变量页、操作日志 UI 展示 secrets |
| 日志 | TaskLog / SSE 对 secretKeys **redaction**；解密失败响应不含明文 |
| Runner | 从 Task **落库密文**解密，合并进 staging `vars.yaml`；不落盘明文 |
| 卸载复用 | 继承上次 deploy 的**落库 encryptedSecrets 快照**；uninstall 不接受新 secrets |
| 应用设置 | secrets **不属于** ApplicationConfig |

**secrets 不得**经 `--extra-vars` 传入 Ansible；合并进 `vars_files` 加载的 staging vars.yaml 即可。

##### 项目仓库 Git at-rest（项目自选 + 参考示例）

项目侧密钥在 Git 中的 **at-rest 加密方案由项目自选**（Ansible Vault、SOPS、TS 脚本、密钥不进仓等均可）。Cyclops **不校验**项目仓内 secrets 路径、文件名或 at-rest 密文格式；CI 须将 at-rest 解密结果整理为扁平 `Record<string, string>`，再按 B1 传输层提交 Webhook。

at-rest 层**仅**负责 Git 存储安全；**不替代** CI→Cyclops 传输加密与 Cyclops 落库加密。与 cluster 镜像 inventory `vault_*`（Ansible Vault）**相互独立**——后者仍由 `ansible-playbook -i inventory` 加载；Runner 可选 `RUNNER_ANSIBLE_VAULT_PASSWORD_FILE`（见 [sample-app-cluster：Ansible Vault（cluster inventory）](../../../fixtures/sample-app-cluster/README.md#ansible-vault)）。

###### 三层加密职责

| 层级 | 方案 | 密钥 | 持有者 |
| --- | --- | --- | --- |
| **Git at-rest** | **项目自选**（参考示例：TS AES-GCM 整文件） | 项目定义（示例：`DEPLOY_SECRETS_LOCAL_KEY`） | 开发者 + CI（**不进仓库**） |
| **CI → Cyclops 传输** | AES-GCM（B1） | `DEPLOY_SECRETS_TRANSPORT_KEY` | CI + Cyclops |
| **Task 落库** | AES-GCM | `DEPLOY_SECRETS_STORAGE_KEY` | Cyclops + Runner |

Cyclops / Runner **不持有**项目 at-rest 密钥，**不接受** at-rest 密文直传 Webhook；桥接逻辑仅在 CI / 项目脚本完成。

###### 推荐仓库布局

Cyclops **不校验**项目仓内路径；**推荐**将 Cyclops 相关文件统一放在 **`deploy/`** 目录下，与 **`deploy/helm-chart/`** 等部署资产并列，便于 CI 以 `deploy/` 为工作目录。

```text
my-app/
├── src/                         # 应用源码（示例）
└── deploy/                      # 部署相关资产（推荐根目录）
    ├── preview.yaml             # 非敏感 Cyclops 配置；敏感项 {{ db_password }} 占位
    ├── secrets.plain.yaml       # 可选；gitignore，本地编辑源
    ├── secrets.enc.yaml         # 参考示例：TS 加密后可提交 Git
    ├── secrets.prod.enc.yaml    # 可选：按环境分文件
    ├── secrets.stage.enc.yaml
    ├── helm-chart/              # 可选：项目自有 Chart（与 preview vars 引用一致）
    │   └── Chart.yaml
    └── scripts/
        ├── secrets-crypto.ts    # 参考示例：at-rest encrypt/decrypt
        └── cyclops-deploy.sh    # 可选：decrypt → B1 → Webhook
```

| 约定 | 说明 |
| --- | --- |
| **`deploy/` 为推荐根** | 已有 `deploy/helm-chart/` 的项目，将 `preview.yaml`、`secrets*` 与 Chart 同置 `deploy/` |
| **文件名项目自定** | Cyclops 只要求 CI 提交 B1 格式；at-rest 文件名（如 `secrets.enc.yaml`）由项目约定 |
| **CI 工作目录** | 流水线以 `deploy/` 为基准，或通过 `DEPLOY_CONFIG_DIR=deploy` 配置 |
| **preview 与 Chart 关系** | `preview.yaml` 的 `vars.app_chart_ref` 等可指向 OCI 远程 Chart，或同仓 `deploy/helm-chart/` 打包后的 ref |

解密后的 secrets 为扁平 key/value，与 `template.secretKeys` / schema `x-secret` 对齐：

```yaml
# decryptAtRestSecrets() 后的逻辑形态（禁止明文提交可被检索的 Git 路径）
db_password: "..."
api_token: "..."
```

###### 参考示例：TS + 单密钥 AES-GCM

以下为 **一种** at-rest 参考实现；项目可替换为 Ansible Vault、SOPS 等，只要 CI 产出相同扁平 map 即可。

**密文文件形态**（整文件加密 `secrets.plain.yaml` 全文）：

```yaml
encoding: aes-gcm-v1-local
nonce: <base64>       # 12 字节
ciphertext: <base64>
tag: <base64>
```

**加密参数**（与 [ApplicationHook crypto](../../../packages/services/cyclops/application-hook/crypto.ts) 同类）：

- 算法：AES-256-GCM
- 密钥：`SHA256(DEPLOY_SECRETS_LOCAL_KEY)` → 32 字节
- AAD：固定字符串 `cyclops:deploy-secrets-local`

**示例 CLI**（在 `deploy/` 目录下）：

```bash
export DEPLOY_SECRETS_LOCAL_KEY='...'   # 本地从密码管理器注入；勿写入仓库、勿 commit

node deploy/scripts/secrets-crypto.ts encrypt \
  --input deploy/secrets.plain.yaml \
  --output deploy/secrets.enc.yaml

node deploy/scripts/secrets-crypto.ts decrypt \
  --input deploy/secrets.enc.yaml
```

`DEPLOY_SECRETS_LOCAL_KEY` **仅**存在于开发者 shell / CI 环境变量（protected variable）。`secrets.plain.yaml` 应加入 `.gitignore`。

完整可运行示例见 [sample-app-cluster：Template 模式手动模拟](../../../fixtures/sample-app-cluster/README.md)（实现后）。

###### CI 桥接流程

```text
Git: deploy/secrets 密文（格式不限）
        │  CI: decryptAtRestSecrets()  # 示例：secrets-crypto.ts decrypt
        ▼
     明文 map（仅 CI 内存，禁止 log / 禁止落盘）
        │  DEPLOY_SECRETS_TRANSPORT_KEY（逐 key AES-GCM）
        ▼
Webhook: secretsEncoding=aes-gcm-v1 + secrets.{nonce,ciphertext,tag}
        │  Cyclops 传输解密 → 落库 re-encrypt
        ▼
     Runner 解密落库密文 → 合并 staging vars.yaml
```

CI 伪步骤：

1. `cd deploy`（或 `DEPLOY_CONFIG_DIR` 指向的目录）
2. 从 CI 密钥库注入项目 at-rest 密钥（若适用；示例为 `DEPLOY_SECRETS_LOCAL_KEY`）
3. `decryptAtRestSecrets()` 得到扁平 map（示例：`node deploy/scripts/secrets-crypto.ts decrypt --input deploy/secrets.enc.yaml`；多环境可选 `secrets.<env>.enc.yaml`）
4. 读取 `preview.yaml` 生成 `previewYaml`；校验 secret key ⊆ `secretKeys`
5. 逐 key B1 加密，组装 Webhook body
6. `POST .../deploy`；**不**打印 secrets 明文或解密后的值

###### 约束与边界

| 约束 | 说明 |
| --- | --- |
| preview 与 secrets 分离 | `preview.yaml` **不得**含 at-rest 密文或明文密码 |
| 不把 at-rest 密文直送 Cyclops | Cyclops 只认 B1 传输格式 `secretsEncoding: aes-gcm-v1` |
| 与 cluster inventory vault 无关 | 项目 deploy secrets 走 Webhook → staging vars；inventory `vault_*` 仍 `-i inventory` 加载 |
| 环境选择 | 多环境时 CI 按 deploy 目标选择对应 secrets 文件 |
| 密钥轮换 | at-rest 密钥轮换 → 项目侧重加密仓库文件；传输密钥轮换 → 更新 CI/Cyclops env；相互独立 |

###### 与 cluster inventory vault 的区别

| | 项目 deploy secrets（CI→Webhook） | cluster `inventories/.../vault_*` |
| --- | --- | --- |
| 归属 | 各项目代码库 | cluster 镜像 / 共享仓库 |
| 内容 | 应用级 secret（如 app DB 密码） | 集群/平台共享 secret（如 Harbor、MongoDB） |
| at-rest 方案 | **项目自选**（参考示例：TS AES-GCM） | Ansible Vault |
| 加载 | CI → Webhook → staging vars | `ansible-playbook -i inventory` 自动加载 |
| Runner at-rest 密钥 | **不需要**（secrets 已在 staging vars） | 可选 `RUNNER_ANSIBLE_VAULT_PASSWORD_FILE` |

#### staging 执行（方案 2）

Runner 收到 Cyclops 转换后的 vars 内容后，创建临时目录（如 `playbooks/sites/.generated/<taskId>/`）：

1. 写入 `vars.yaml`（preview 转换结果 + Runner 内存合并解密后的 secrets）。
2. 复制或引用 `general/deploy.yaml` / `uninstall.yaml`。
3. 执行 `ansible-playbook ... --extra-vars '<overrides>'`（**不含 secrets**）。
4. 任务结束后清理临时目录与内存中的解密 secrets。

#### 防覆盖机制（reservedKeys）

**previewYaml 校验：**

1. YAML 解析成功；通过 `preview.schema.json` 校验（含 `vars`、`dns` 段）。
2. `vars` 段顶层 key 不得与 reservedKeys 重叠。

**secrets 校验：**

1. `secretsEncoding` 必须为 `aes-gcm-v1`；明文 value 或缺省 encoding → `400 APPLICATION_SECRET_PLAINTEXT_NOT_ALLOWED`。
2. 逐 key 用传输密钥解密；失败 → `400 APPLICATION_SECRET_DECRYPT_FAILED`（响应不含明文）。
3. key 必须在 secretKeys / schema `x-secret` 允许列表内。
4. key 不得出现在 overrides 中；不得 ∈ reservedKeys。
5. 未知 key → `400 APPLICATION_VARIABLE_UNKNOWN`。
6. 解密成功后立即 re-encrypt（落库层）再写入 Task。

**overrides 校验：**

1. 扁平 string map；key 必须在 overridableKeys 允许列表内。
2. key 与 reservedKeys 求交集 → 非空则拒绝（`400 APPLICATION_VARIABLE_NOT_OVERRIDABLE`）。
3. 未知 key → `400 APPLICATION_VARIABLE_UNKNOWN`。

reservedKeys 来源：inventory `group_vars` 变量名 + Ansible 特殊变量 + cluster `overridable-keys.json` 之外的 inventory 同名 key。

Ansible 中 `--extra-vars` 优先级高于 vars_files，故 overrides 仅限白名单模版变量，禁止覆盖 inventory 共享变量名。

#### 安全不变量

1. 共享变量只由 inventory 提供。
2. previewYaml 不含真实密码；secrets 存于项目 at-rest 密文（或 CI 密钥库），经 CI 解密后 B1 加密提交。
3. Git 仓库 secrets 路径无明文密码（密文或 gitignore）；HTTPS body / CI 日志无明文；Task 落库加密；UI / API / 日志不暴露明文。
4. overrides 与 secrets 通道分离；secrets 不可覆盖、不可经 extra-vars 传递。
5. Cyclops 不解项目 at-rest 格式；Runner template 通道不依赖项目 at-rest 密钥（cluster inventory 仍可选 `RUNNER_ANSIBLE_VAULT_PASSWORD_FILE`，与项目 deploy secrets 无关）。
6. Cyclops 解密传输密文后 re-encrypt 存 Task；Runner 仅接触落库密文。
7. Task 持久化 previewYaml、落库 encryptedSecrets、overrides 快照；卸载复用 deploy 快照。

### Playbook 执行

template 模式不渲染 J2；Cyclops 校验 vars + overrides，Runner staging 后执行：

| 步骤 | 行为 |
| --- | --- |
| 1 | 读取 `playbook.mode`、`template.sitePath`（默认 `general`）、`image`、`tag`、`inventory` |
| 2 | 解析 `previewYaml`、`overrides`、加密 `secrets`（deploy 来自请求；uninstall 继承上次 deploy 落库快照） |
| 3 | 传输层解密 secrets → secretKeys 校验 → 落库 re-encrypt + preview→vars 转换 + overrides 检查 |
| 4 | 创建 PlaybookTask：含 `previewYaml` 快照、**落库 encryptedSecrets**、`extraVarsJson`（= overrides，不含 secrets） |
| 5 | Runner 解密落库 secrets → 合并 staging vars.yaml → 执行 general playbook + `--extra-vars overrides` |

校验失败时，拒绝创建任务，不进入 Runner 队列。

### 与现有概念的关系

| 现有概念 | template 模式下的变化 |
| --- | --- |
| `playbook.site` | **保留字段**；语义变为虚拟分组名；不参与 playbookPath |
| `playbook.extraVars` | site 模式不变；template 模式 overrides 走同一 extraVarsJson 通道 |
| PlaybookTask | 含 `mode`、`previewYaml` 快照、**落库 encryptedSecrets**（非传输密文）、`extraVarsJson`（仅 overrides） |
| deployStatus / 并发保护 / Webhook | 行为不变，与 [当前产品模型](../current/application/product-domain-model/) 一致 |
| 变量错误码 | 复用 `APPLICATION_VARIABLE_*`；新增 `APPLICATION_SECRET_PLAINTEXT_NOT_ALLOWED`、`APPLICATION_SECRET_DECRYPT_FAILED`、schema 失败码 |

### 兼容范围

| 范围 | 策略 |
| --- | --- |
| 已有 site 模式应用 | 完全兼容，无需配置变更 |
| 新应用 | 可选用 site 或 template 模式 |
| Admin UI 应用设置 | 列表列名改为「站点 / 分组」；`site` 列继续用于筛选 |
| Runner | site 模式不变；template 模式：Cyclops 转换 preview→vars，Runner 持有落库密钥解密 secrets + staging + general playbook |
| Cyclops 环境变量 | 新增 `DEPLOY_SECRETS_TRANSPORT_KEY`、`DEPLOY_SECRETS_STORAGE_KEY`（可与 webhook 密钥分离） |
| cluster 镜像 | 新增 `playbooks/sites/general/`、`preview.schema.json`；与现有 site 目录共存 |

---

## 验收

### T1 应用配置：template 模式注册

**Given** CI Runner 持有有效 Token
**When** `PUT /api/settings/applications/:id`，`playbook.mode` 为 `template`，含合法 `site`（虚拟分组名）、`template.sitePath`（或默认 `general`）与 `image`、`tag`、`inventory`
**Then** 返回 `201` 或 `200`；应用配置持久化；Admin UI 可按 `site` 筛选

### T2 应用配置：template 模式缺少必填字段

**Given** 同上
**When** `playbook.mode` 为 `template` 但未提供 `site` 或 `template` 对象
**Then** 返回 `400 APPLICATION_CONFIG_INVALID`，不写入数据库

### T2a 应用设置列表：按虚拟 site 筛选

**Given** 存在多个 template 模式应用，`playbook.site` 分别为 `my-app`、`payment`
**When** 管理员在应用设置页按「站点 / 分组」筛选 `my-app`
**Then** 仅展示 `site` 为 `my-app` 的应用

### T3 部署：CI 提交加密 secrets + previewYaml + overrides 并成功执行

**Given** 应用为 template 模式，CI 持有 `DEPLOY_SECRETS_TRANSPORT_KEY`，cluster 镜像含 `general/deploy.yaml`，无 active 任务
**When** CI 通过 Webhook `POST .../deploy`，body 含 `secretsEncoding: aes-gcm-v1`、AES-GCM 加密的 `secrets.db_password`、`previewYaml` 与 `overrides`
**Then** 返回 `202`；Cyclops 解密 → re-encrypt 落库 → 转换 preview→staging vars.yaml；Runner 解密合并后执行；namespace 进入 DEPLOYED

### T4 部署：previewYaml schema 校验失败

**Given** 应用配置了 `template.schema`
**When** Webhook deploy 提交的 `previewYaml` 解析失败、缺少 `vars`/`dns` 段或结构不符合 schema
**Then** 返回 `400 APPLICATION_VARIABLE_INVALID`；不创建 PlaybookTask

### T4a 部署：overrides 含未授权 key

**Given** 应用配置了 `template.overridableKeys`
**When** overrides 含不在 allowlist 内的 key
**Then** 返回 `400 APPLICATION_VARIABLE_UNKNOWN`；不创建任务

### T5 部署：overrides 试图覆盖 inventory 共享变量

**Given** 应用为 template 模式，`deploy` 等变量已在 inventory group_vars 中定义
**When** overrides 含 reserved key（如 `deploy`、`cluster_name`）
**Then** 返回 `400 APPLICATION_VARIABLE_NOT_OVERRIDABLE`；不创建任务

### T6 部署：general playbook 不存在

**Given** 应用 `template.sitePath` 指向 cluster 镜像中不存在的目录
**When** 触发 deploy
**Then** Runner 执行失败；任务状态为 `ERROR`（playbook 路径不存在）

### T7 卸载：复用上次 deploy 的 previewYaml、secrets 与 overrides

**Given** 应用已成功 template 模式 deploy，含加密 secrets 快照
**When** 触发 uninstall，body 为空
**Then** Cyclops 复用上次 deploy 的 previewYaml、encryptedSecrets、overrides 快照；Runner 解密合并后 staging；卸载成功

### T8 卸载：未部署

**Given** 应用 namespace 不存在
**When** 触发 uninstall
**Then** 返回「应用未部署，无需卸载」/ `409 APPLICATION_NOT_INSTALLED`

### T9 并发保护

**Given** 应用已有 active playbook 任务
**When** 再次触发 deploy/uninstall
**Then** 返回 `409 APPLICATION_DEPLOY_IN_PROGRESS`

### T10 site 模式回归

**Given** 应用 `playbook.mode` 为 `site`（或未设置 mode）
**When** 触发 deploy/uninstall
**Then** 行为与 [当前验收场景](../current/application/acceptance-scenarios/) 一致；不读取 previewYaml / overrides / secrets

### T11 CI/CD 典型发布流程

**Given** 项目仓库 `deploy/` 下维护 `preview.yaml`（敏感项占位）与 at-rest 加密的 secrets 文件；CI 持有 `DEPLOY_SECRETS_TRANSPORT_KEY` 与项目 at-rest 密钥（若适用，示例为 `DEPLOY_SECRETS_LOCAL_KEY`）
**When** 流水线 at-rest 解密 → B1 加密 → `PUT` 应用配置 → `GET .../hooks` → `POST` deploy Webhook（`secretsEncoding: aes-gcm-v1` + encrypted secrets + previewYaml + overrides）
**Then** 全程无需修改共享 cluster 仓库；Git 无明文密码；HTTPS body 与 CI 日志无明文；部署结果与 preview + overrides + secrets 一致

### T12 审计：Task 持久化变量快照

**Given** template 模式 deploy 成功
**When** 查询 Task 参数
**Then** 含 `previewYaml` 与 `extraVarsJson`（overrides）；含 **encryptedSecrets**（无明文）；Admin UI 不展示 secrets

### T13 部署：secrets 落库加密存储

**Given** CI 提交 AES-GCM 加密的 `secrets.db_password`
**When** Task 创建成功
**Then** `Task.parameters` 中为**落库层**加密形态（非传输密文、无明文）

### T13a 部署：拒绝明文 secrets

**Given** 应用为 template 模式
**When** Webhook deploy 的 `secrets` 含明文字符串 value，或缺少 `secretsEncoding: aes-gcm-v1`
**Then** 返回 `400 APPLICATION_SECRET_PLAINTEXT_NOT_ALLOWED`；不创建 Task

### T13b 部署：传输密文解密失败

**Given** CI 提交 tampered 或错误密钥加密的 secrets
**When** Cyclops 传输层解密失败
**Then** 返回 `400 APPLICATION_SECRET_DECRYPT_FAILED`；响应体不含明文；不创建 Task

### T14 部署：禁止经 overrides 传递 secrets

**Given** `db_password` 为 secretKey
**When** overrides 含 `db_password`
**Then** 返回 `400 APPLICATION_VARIABLE_NOT_OVERRIDABLE`

### T15 日志：secrets redaction

**Given** deploy 任务执行并产生 Ansible 日志
**When** 查看操作日志 SSE 或 TaskLog
**Then** 不出现 secrets 明文；已知 secretKeys 打码为 `***`

### T16 应用设置不含 secrets

**Given** template 模式应用已配置
**When** 管理员查看「设置 → 应用设置」或编辑 ApplicationConfig JSON
**Then** 不出现 secrets 字段；secrets 仅存在于 deploy Task 快照

### T17 项目仓库：secrets 密文文件可提交 Git

**Given** 项目 `deploy/secrets.enc.yaml`（at-rest 加密，无明文；方案项目自选）
**When** 推送到 Git 远程
**Then** 仓库内无明文密码；文件可被 CI `decryptAtRestSecrets()` 解密（示例：`secrets-crypto.ts decrypt`）

### T18 CI：at-rest 解密后 B1 提交

**Given** CI 持有正确项目 at-rest 密钥（若适用）与 `DEPLOY_SECRETS_TRANSPORT_KEY`
**When** CI 对 secrets 密文解密并按 B1 组装 Webhook body
**Then** deploy 成功；Cyclops Task 中为落库 encryptedSecrets；CI 日志与 artifact 无明文 secrets

### T19 CI：at-rest 密钥错误

**Given** CI 使用错误项目 at-rest 密钥（或密文被篡改）
**When** 流水线尝试解密 secrets 密文
**Then** CI 步骤失败；**不**调用 Cyclops deploy Webhook

---

## 参考

- [当前产品模型：应用配置与部署](../current/application/product-domain-model/)
- [当前验收场景：部署/卸载](../current/application/acceptance-scenarios/)
- [工程文档：应用部署](../../../engineering/application/deploy.md)
- [工程文档：CI Runner API](../../../engineering/application/ci-runner-api.md)
- [工程文档：Web Hook](../../../engineering/application/web-hook.md)
- [sample-app-cluster：Template 模式手动模拟（TS at-rest 参考示例）](../../../fixtures/sample-app-cluster/README.md)
- [sample-app-cluster：Ansible Vault（cluster inventory）](../../../fixtures/sample-app-cluster/README.md#ansible-vault)
