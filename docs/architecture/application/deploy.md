# 应用部署功能开发文档

> **已下线（2026-11）**：本文描述的是旧的部署链路（runner + Ansible playbook + webhook），相关代码已删除，仅作历史参考。现在的做法见 [应用部署](../deploy/overview.md)。

## 功能概述

提供 Cyclops 应用级部署、重新部署和卸载能力：用户在应用详情页点击「部署应用」「重新部署」或「卸载应用」后，Admin 创建 `ANSIBLE_PLAYBOOK_APPLY` 异步任务，Runner 消费 BullMQ 消息，拉取包含 Ansible playbook 的 cluster 镜像，并通过 Docker-in-Docker 执行指定站点的 playbook。

---

## 架构总览

```text
Admin (Next.js)                         Services                         Runner (BullMQ Worker)
──────────────────────────────────      ───────────────────────────      ─────────────────────────────────────
应用详情页按钮                            deployApplication()              消费 ANSIBLE_PLAYBOOK_APPLY
  部署 / 重新部署 / 卸载                   uninstallApplication()
  └─ Server Action                         ├─ 读取应用配置                     ├─ 校验 kubeconfig / vault 文件
       ├─ createTask()                     ├─ 防止同站点重复部署                ├─ docker login
       └─ revalidatePath()                 └─ 写入 Task + BullMQ job           ├─ docker pull cluster:<tag>
                                                                            └─ docker run cluster:<tag>
前端刷新应用详情
  └─ getApplicationDetail()
       └─ deployTask 摘要
            PENDING / RUNNING / ERROR
```

`Admin` 只负责创建任务和展示状态；`Runner` 才实际执行 playbook。脚本位于 cluster 镜像中，当前约定路径为：

```text
playbooks/sites/<site>/deploy.yaml
playbooks/sites/<site>/uninstall.yaml
```

---

## 服务层

### 应用部署入口

`services/cyclops/application/deploy.ts`

| 函数 | 签名 | 说明 |
| --- | --- | --- |
| `deployApplication` | `(input: { appId: string }) => Promise<Task>` | 创建应用部署任务 |
| `redeployApplication` | `(input: { appId: string }) => Promise<Task>` | 创建应用重新部署任务，当前与部署共用同一执行路径 |
| `uninstallApplication` | `(input: { appId: string }) => Promise<Task>` | 创建应用卸载任务；创建前校验 namespace 存在 |
| `getCurrentApplicationDeployTask` | `(appId: string) => Promise<ApplicationDeployTaskSummary \| undefined>` | 查询应用当前活跃/最近错误的 playbook 任务摘要 |
| `getLatestApplicationDeployTask` | `(appId: string) => Promise<Task \| null>` | 查询应用最近一次部署任务（任意终态，排除 uninstall） |

部署 / 卸载任务参数由应用配置生成：

```ts
{
  action: "deploy", // 或 "uninstall"
  applicationId: application.id,
  extraVarsJson: JSON.stringify(application.playbook.extraVars ?? {}),
  image: application.playbook.image,
  inventory: application.playbook.inventory,
  playbookPath: `playbooks/sites/${application.playbook.site}/${action}.yaml`,
  site: application.playbook.site,
  tag: application.playbook.tag,
}
```

任务类型固定为：

```text
TaskType.ANSIBLE_PLAYBOOK_APPLY
```

### 并发保护

服务层会先查询同一 `applicationId` 是否存在 `PENDING` 或 `RUNNING` 的 playbook 任务。如果存在，则拒绝创建新任务并返回：

```text
应用正在部署或卸载中，请稍候
```

这样可以避免同一应用重复点击后产生并发 playbook 执行。卸载任务还会额外校验 namespace 是否存在；不存在时返回「应用未部署，无需卸载」。

### 部署任务摘要

`getApplicationDetail(appId)` 会附带 `deployTask`：

```ts
type ApplicationDeployTaskSummary = {
  action: "deploy" | "uninstall";
  id: string;
  status: TaskStatus;
  updatedAt: string;
};
```

查询规则：

| 场景 | 返回 |
| --- | --- |
| 存在 `PENDING` / `RUNNING` 任务 | 返回最新 active task |
| 不存在 active task，但最新任务是 `ERROR` | 返回最新 error task |
| 最新任务成功或无任务 | 不返回 `deployTask` |

该字段只用于页面禁用按钮、区分部署 / 卸载文案和失败 toast，不参与 Kubernetes 部署态推导。

---

## 应用配置

应用部署读取数据库 `Application` 表中的应用级 `playbook` 配置。`inventory` 已移动到 `application.playbook.inventory`，因此不同应用可以指向不同目标集群。

```json
{
  "id": "sample-app-uat",
  "namespace": "sample-app-uat",
  "playbook": {
    "image": "harbor.36node.com/cyclops/cluster",
    "inventory": "z-aliyun-stage",
    "site": "sample-app",
    "tag": "main",
    "externalHelmChart": {
      "registry": "harbor.36node.com"
    },
    "extraVars": {
      "deploy": {
        "default": "uat",
        "overridable": false
      }
    }
  }
}
```

| 字段 | 说明 |
| --- | --- |
| `applications[].id` | 应用唯一标识，同时决定 Admin URL 路径 |
| `applications[].playbook.image` | 包含 Ansible playbook 的 cluster 镜像 |
| `applications[].playbook.inventory` | 传给 ansible-playbook 的 inventory 名称，Runner 会拼成 `inventories/<inventory>` |
| `applications[].playbook.site` | Ansible playbook 站点名，仅用于 runner 执行路径 |
| `applications[].playbook.tag` | cluster 镜像 tag |
| `applications[].playbook.externalHelmChart.registry` | 可选；配置后 Runner 会在 playbook 容器内登录该 Helm OCI registry |
| `applications[].playbook.extraVars` | 传给 `ansible-playbook --extra-vars` 的变量 |

`extraVars` 会被序列化为 JSON 字符串，Runner 端要求它是 object，并且所有 value 都是字符串。

---

## Admin 页面

### Server Actions

`apps/admin/app/(authenticated)/applications/[appId]/action.ts`

```ts
export const deployApplicationAction = createAction(
  async (input: DeployApplicationInput) => {
    const task = await deployApplication(input);
    revalidatePath(applicationPath(input.appId));
    return task;
  }
);

export const redeployApplicationAction = createAction(
  async (input: DeployApplicationInput) => {
    const task = await redeployApplication(input);
    revalidatePath(applicationPath(input.appId));
    return task;
  }
);

export const uninstallApplicationAction = createAction(
  async (input: UninstallApplicationInput) => {
    const task = await uninstallApplication(input);
    revalidatePath(applicationPath(input.appId));
    return task;
  }
);
```

创建任务成功后刷新当前应用详情页，让按钮和部署任务摘要立即反映最新状态。

### 部署按钮

`apps/admin/app/(authenticated)/applications/[appId]/components/application-deploy-button.tsx`

| 模式 | 行为 |
| --- | --- |
| `deploy` | 未部署态显示「部署应用」，点击后直接创建任务 |
| `redeploy` | 已部署态显示「重新部署」，点击后弹确认框 |

按钮禁用规则：

```text
isPending || deployTask.status === PENDING || deployTask.status === RUNNING
```

任务提交成功后显示：

```text
部署任务已提交
重新部署任务已提交
```

active task 期间按钮都会 disabled。只有与当前 active task 同类的按钮显示 loading 文案：部署 / 重新部署任务中，部署按钮显示「部署中...」、重新部署按钮显示「重新部署中...」；卸载任务中，卸载按钮显示「卸载中...」。其他按钮只禁用，不改文案。

创建任务失败时显示后端错误，例如：

```text
部署失败：应用正在部署或卸载中，请稍候
```

### 卸载按钮

`apps/admin/app/(authenticated)/applications/[appId]/components/application-uninstall-button.tsx`

已部署应用页展示「卸载应用」按钮。点击后弹出二次确认：

```text
确定要卸载 <应用名> 吗？这将删除 namespace 下所有 Kubernetes 资源，操作不可撤销。
```

确认后创建 `action="uninstall"` 的 `ANSIBLE_PLAYBOOK_APPLY` 任务，任务参数中的 `playbookPath` 为：

```text
playbooks/sites/<site>/uninstall.yaml
```

卸载期间「卸载应用」与「重新部署」均 disabled；「卸载应用」显示「卸载中...」，「重新部署」保持原文案。namespace 删除后，`getApplicationDetail()` 返回 `isDeployed=false`，页面通过 `AutoRefresh` 自动切到暂未部署状态页。

### 失败通知

`apps/admin/app/(authenticated)/applications/[appId]/components/application-playbook-task-notifier.tsx`

页面收到最近的 `ERROR` playbook 任务时显示一次性 toast：

```text
部署失败，请查看任务日志
卸载失败，请查看任务日志
```

去重策略：

- 当前页面会记录本次观察过的 active task。
- `sessionStorage` 保存已经 toast 过的 task id。
- 最近 10 分钟内的 error task 即使刷新页面也会提示一次。

---

## Runner 服务

### Worker 分发

`apps/runner/src/index.ts`

Runner 收到 BullMQ job 后先把任务更新为 `RUNNING`，并写入 `jobId` 和 `startedAt`。根据任务类型分发：

| 任务类型 | Handler |
| --- | --- |
| `CONTAINER_IMAGE_PUSH` | `handleContainerImagePush` |
| `ANSIBLE_PLAYBOOK_APPLY` | `handleAnsiblePlaybookApply` |

Handler 成功后任务变为 `SUCCEEDED`，失败时：

1. 写 BullMQ job log：`Error: <message>`
2. 标记任务为 `ERROR`
3. 重新抛出错误，让 BullMQ job 进入 failed 集合

### Ansible Playbook Apply

`apps/runner/src/ansible-playbook-apply.ts`

Runner 执行流程：

```text
1. 校验任务参数
2. 校验 kubeconfig 文件可读
3. 如配置 vault password 文件，则校验其可读
4. 登录 Harbor 拉取 playbook 镜像
5. docker pull <playbook image>:<tag>
6. docker create <playbook image>:<tag>；如配置 externalHelmChartRegistry，容器内先执行 helm registry login，再执行 ansible-playbook
7. docker cp kubeconfig / vault password 到 playbook 容器
8. docker start -a <container>
9. docker rm -f <container>
```

参数校验规则：

| 参数 | 规则 |
| --- | --- |
| `action` | 必须是 `"deploy"` 或 `"uninstall"` |
| `applicationId` | 非空字符串，用于 Cyclops 任务归属 |
| `site` | 非空字符串 |
| `image` | 非空字符串 |
| `tag` | 非空字符串 |
| `inventory` | 非空字符串 |
| `playbookPath` | 必须匹配 `playbooks/sites/<site>/(deploy\|uninstall).yaml` 结构，并且文件名必须与 `action` 一致 |
| `externalHelmChartRegistry` | 可选；非空字符串，存在时要求 runner 已配置 `HARBOR_USERNAME` 和 `HARBOR_PASSWORD` |
| `extraVarsJson` | JSON object，且所有 value 都是字符串 |

### Docker 调用

`apps/runner/src/docker.ts`

Runner 使用 `spawn` 参数数组调用 Docker，不通过 shell 拼接命令，避免 `extraVars` 和路径 quoting 问题。

所有 stdout / stderr chunk 会写入 BullMQ job log，便于排查 `docker pull`、`docker run`、ansible playbook 的失败原因。

---

## 运行时配置

### 必需配置

Runner 需要能访问 Docker socket、Harbor 凭据和 kubeconfig。

| 配置 | 默认值 / 来源 | 说明 |
| --- | --- | --- |
| `REDIS_URL` | 部署环境注入 | BullMQ 连接 |
| `DATABASE_URL` | 部署环境注入 | Task 状态更新 |
| `HARBOR_HOST` | 部署环境注入 | 镜像 registry host |
| `HARBOR_USERNAME` | 部署环境注入 | Harbor 登录用户名，支持普通账号和 robot 账号 |
| `HARBOR_PASSWORD` | 部署环境注入 | Harbor 登录密码 |
| `KUBERNETES_KUBECONFIG_PATH` | 可选覆盖 | admin 和 runner 共用的 kubeconfig 文件路径，默认 `data/kube_config.placeholder` |

Runner 选择 kubeconfig 源文件的优先级：

```text
KUBERNETES_KUBECONFIG_PATH
→ data/kube_config.placeholder
```

如果部署模板已经把 kubeconfig 挂到 `KUBERNETES_KUBECONFIG_PATH`，Runner 会直接复用该路径。否则会使用镜像内置的 placeholder 文件。

### kubeconfig Secret 挂载

建议使用已有 secret：

```text
secret: cyclops-kubeconfig
key: kubeconfig
```

如果使用 kubeconfig Secret，建议挂载到 runner 容器内的目标路径：

```text
/run/secrets/cyclops-kubeconfig/kubeconfig
```

示例 Kubernetes 配置：

```yaml
volumeMounts:
  - name: cyclops-kubeconfig
    mountPath: /run/secrets/cyclops-kubeconfig
    readOnly: true

volumes:
  - name: cyclops-kubeconfig
    secret:
      secretName: cyclops-kubeconfig
```

如果使用 `subPath` 挂单文件，也要确保最终文件路径仍然是：

```text
/run/secrets/cyclops-kubeconfig/kubeconfig
```

如果复用现有 `KUBERNETES_KUBECONFIG_PATH`，例如：

```text
/var/run/cyclops/kubeconfig
```

则不需要额外挂载默认路径。

### vault 配置

```env
RUNNER_ANSIBLE_VAULT_PASSWORD_FILE=/run/secrets/ansible-vault/password
```

Runner 默认使用 `data/vault_pass.placeholder`，因此每次启动 cluster 容器都会复制一个 vault password file。需要解密真实 vault 数据时，用 `RUNNER_ANSIBLE_VAULT_PASSWORD_FILE` 覆盖为真实文件路径。

Runner 会把选中的文件复制到 cluster 容器：

```text
/tmp/cyclops-ansible-vault-password
```

并设置：

```text
ANSIBLE_VAULT_PASSWORD_FILE=/tmp/cyclops-ansible-vault-password
```

---

## cluster 容器执行形态

Runner 不直接在自身容器里运行 `ansible-playbook`，而是通过 Docker 拉起 cluster 镜像。执行时不使用 host bind mount 透传 kubeconfig，而是先创建容器，再用 `docker cp` 把 Runner 容器内可读的文件复制进 playbook 容器：

```text
docker create \
  -e KUBECONFIG=/tmp/cyclops-kubeconfig \
  harbor.36node.com/cyclops/cluster:<tag> \
  ansible-playbook \
  -i inventories/<inventory> \
  playbooks/sites/<site>/<action>.yaml \
  --extra-vars '<extraVarsJson>'

docker cp <KUBERNETES_KUBECONFIG_PATH> <container>:/tmp/cyclops-kubeconfig
docker start -a <container>
docker rm -f <container>
```

当任务参数包含 `externalHelmChartRegistry` 时，Runner 会额外把 `HARBOR_USERNAME`、`HARBOR_PASSWORD` 和 `EXTERNAL_HELM_CHART_REGISTRY` 传入 playbook 容器，并把启动命令包装为：

```text
printf %s "$HARBOR_PASSWORD" | helm registry login "$EXTERNAL_HELM_CHART_REGISTRY" --username "$HARBOR_USERNAME" --password-stdin
ansible-playbook -i inventories/<inventory> playbooks/sites/<site>/<action>.yaml --extra-vars '<extraVarsJson>'
```

因此 kubeconfig 文件只需要满足：

1. Runner 容器内可读。
2. 文件内容是 cluster playbook 可直接使用的 kubeconfig。

在当前 DinD sidecar 模式下，Docker daemon 运行在 dind 容器里，不能假设它能看到 Runner 容器中的 secret mount 路径。使用 `docker cp` 可以避免 bind mount 源路径在两个容器之间不一致导致的空文件或缺失文件问题。Runner 镜像只需要 `docker-cli`，不再自己启动 `dockerd`。

---

## 任务状态与日志

### Task 状态

| 状态 | 触发点 |
| --- | --- |
| `PENDING` | `createTask()` 写入任务并推入 BullMQ |
| `RUNNING` | Runner 开始处理 job |
| `SUCCEEDED` | Handler 完成且无异常 |
| `ERROR` | Handler 抛错或未知任务类型 |

### BullMQ job log

Runner 会写入以下类型日志：

```text
Processing job <id> type=ANSIBLE_PLAYBOOK_APPLY
Logging in to harbor.36node.com
Docker login succeeded for harbor.36node.com
Pulling harbor.36node.com/cyclops/cluster:<tag>
Running ansible playbook playbooks/sites/<site>/<action>.yaml for <site> (action=<action>)
Error: <message>
```

当前 Admin 页面只提示失败，不展示完整 job log。排查时可从 BullMQ Redis 读取：

```bash
redis-cli lrange bull:cyclops:<jobId>:logs 0 -1
redis-cli hgetall bull:cyclops:<jobId>
```

---

## 常见问题排查

### kubeconfig 使用 placeholder

当前实现会按以下优先级取路径：

```text
KUBERNETES_KUBECONFIG_PATH
→ data/kube_config.placeholder
```

如果没有设置 `KUBERNETES_KUBECONFIG_PATH`，runner 会复制 placeholder 给 cluster 容器。placeholder 只能保证文件存在，不能访问真实集群。

### `KUBERNETES_KUBECONFIG_PATH 不存在或不可读`

说明默认路径已生效，但 runner 容器内没有对应文件，或文件权限不可读。

检查项：

```bash
kubectl -n <namespace> exec runner-0 -c runner -- \
  sh -lc 'ls -la /run/secrets/cyclops-kubeconfig; test -r /run/secrets/cyclops-kubeconfig/kubeconfig; echo readable=$?'
```

如果环境设置了 `KUBERNETES_KUBECONFIG_PATH`，也要检查该路径：

```bash
kubectl -n <namespace> exec runner-0 -c runner -- \
  sh -lc 'echo "$KUBERNETES_KUBECONFIG_PATH"; test -r "$KUBERNETES_KUBECONFIG_PATH"; echo readable=$?'
```

如果 namespace 中已有 `secret/cyclops-kubeconfig`，但 runner 仍读不到，需要修复 Helm/部署模板，把 secret 挂载到 runner，而不是只挂到 admin。

### `docker pull` 失败

检查：

- `HARBOR_HOST` 是否与镜像 registry 匹配。
- `HARBOR_USERNAME` / `HARBOR_PASSWORD` 是否注入 runner。
- cluster 镜像 tag 是否存在。

### playbook 容器启动失败

检查：

- Runner 容器内 kubeconfig 是否可读。
- `docker create` / `docker cp` / `docker start -a` 是否成功。
- playbook 路径是否存在于 cluster 镜像。
- `inventory` 是否存在于 cluster 镜像的 `inventories/` 目录。
- `extraVarsJson` 是否符合 playbook 预期。

### playbook 权限失败

检查 kubeconfig 对应 service account 是否有目标 namespace 的 Helm 部署权限。当前功能只负责透传 kubeconfig，不在 Cyclops 内部提升权限。

---

## 验收清单

1. PR / UAT 环境 runner pod 正常运行：

   ```bash
   kubectl -n <namespace> get pod runner-0
   ```

2. runner 容器内可读 kubeconfig：

   ```bash
   kubectl -n <namespace> exec runner-0 -c runner -- \
     sh -lc 'test -r "${KUBERNETES_KUBECONFIG_PATH:-data/kube_config.placeholder}"'
   ```

3. 应用详情页未部署应用显示「部署应用」，已部署应用显示「卸载应用」和「重新部署」。

4. 点击部署后创建 `ANSIBLE_PLAYBOOK_APPLY` 任务，并在页面禁用按钮。

5. BullMQ job log 中能看到 `docker login`、`docker pull`、`Running ansible playbook`。

6. 任务成功后状态为 `SUCCEEDED`，应用详情刷新后显示部署出的 Kubernetes 服务。

7. 任务失败后状态为 `ERROR`，页面只 toast 一次「部署失败，请查看任务日志」。

8. 点击「卸载应用」并确认后创建 `action="uninstall"` 的 `ANSIBLE_PLAYBOOK_APPLY` 任务，任务成功删除 namespace 后页面切到「暂未部署」。

9. 卸载失败后状态为 `ERROR`，页面只 toast 一次「卸载失败，请查看任务日志」。

---

## 非目标

- 不实现部署历史页面。
- 不在 Admin 里直接执行 Ansible。
- 不在页面展示完整 BullMQ job log。
- 不绕过 kubeconfig 权限限制或自动创建高权限凭据。
