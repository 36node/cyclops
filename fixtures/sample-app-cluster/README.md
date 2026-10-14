# Sample App 集群

本目录是 sample app 的 Kubernetes 部署夹具，使用 Ansible 调用 kubectl 和 Helm，将 `charts/sample-app` 部署到目标集群。

## 本地 Ansible 执行

在执行所有操作之前，先进入 cluster 所在的目录：

```shell
cd fixtures/sample-app-cluster
```

如果使用宿主机上的 Ansible，先安装 collections。Docker runtime image 已经内置 collections，不需要在宿主机重复安装：

```shell
ansible-galaxy install -r requirements.yaml
```

如果 playbook 需要解密 Ansible Vault，通过 `ANSIBLE_VAULT_PASSWORD_FILE` 指定 vault password 文件。demo 环境可以从示例文件复制：

```shell
cp .vault_pass.example .vault_pass
export ANSIBLE_VAULT_PASSWORD_FILE="$PWD/.vault_pass"
```

### 受限 kubeconfig

下面的步骤需要先使用集群管理员 kubeconfig 执行，用于生成一个受限 kubeconfig，context 名称为 `z-haivivi-stage`：

- 允许创建 / 删除 namespace，但只能操作 `sample-app-uat`
- 允许集群范围读取资源，方便 Helm wait 和排查部署状态
- 允许集群范围提交 sample-app Helm chart 需要的写操作，但通过 `ValidatingAdmissionPolicy` 限制只能写入 `sample-app-uat`
- 不允许在其他 namespace 内创建 / 更新 / 删除资源

> 注意：`kubectl auth can-i` 只检查 RBAC，不会检查 `ValidatingAdmissionPolicy`。因为这里授予了集群范围写 RBAC，验证写入限制时需要使用 `--dry-run=server` 发起真实 admission 请求。
> `ValidatingAdmissionPolicy` 的 `operations` 不支持 `PATCH`，patch 请求会作为 `UPDATE` admission 操作被校验；RBAC 中仍然需要保留 `patch` verb 供 Helm 使用。

创建 RBAC 和 `ValidatingAdmissionPolicy`：

```shell
kubectl apply -f sample-app-deployer.yaml
```

生成受限 kubeconfig：

```shell
bash sample-app-kubeconfig.sh
```

生成的 kubeconfig 文件为 `sample-app-deployer.kubeconfig`。

### 部署 sample-app

```shell
KUBECONFIG=sample-app-deployer.kubeconfig \
ansible-playbook playbooks/sites/sample-app/deploy.yaml \
  -e "deploy=uat cronjob_schedule='*/10 * * * *'"
```

卸载 `sample-app`：

```shell
KUBECONFIG=sample-app-deployer.kubeconfig \
ansible-playbook playbooks/sites/sample-app/uninstall.yaml \
  -e "deploy=uat"
```

## Docker Runtime Image

本目录也可以构建为 Ansible runtime image，用于通过 `docker run` 执行 playbook。CI 会像 `admin`、`runner`、`db` 镜像一样构建并推送：

```shell
harbor-sh.haivivi.cn/cyclops/cluster:<tag>
```

CI 默认构建 `linux/amd64` 镜像，本地开发镜像名建议使用：

```shell
harbor-sh.haivivi.cn/cyclops/cluster:dev
```

### 构建镜像

```shell
docker build --platform linux/amd64 \
  -t harbor-sh.haivivi.cn/cyclops/cluster:dev .
```

在 arm64 macOS 上本地调试时，可以构建原生 `linux/arm64` 镜像，避免模拟 `linux/amd64` 运行：

```shell
docker build --platform linux/arm64 \
  --build-arg TARGETARCH=arm64 \
  -t harbor-sh.haivivi.cn/cyclops/cluster:dev .
```

Dockerfile 使用固定的 `python:3.12-alpine` 作为基础镜像。

也可以通过仓库根目录的 Bake target 构建。若仍在 `fixtures/sample-app-cluster` 目录内，可用子 shell 回到仓库根目录：

```shell
(cd ../.. && \
  CLUSTER_TAGS=harbor-sh.haivivi.cn/cyclops/cluster:dev \
  docker buildx bake -f docker-bake.hcl cluster --load)
```

Bake 默认平台同样是 `linux/amd64`。本地 arm64 调试可覆盖平台：

```shell
(cd ../.. && \
  CLUSTER_TAGS=harbor-sh.haivivi.cn/cyclops/cluster:dev \
  CLUSTER_PLATFORMS=linux/arm64 \
  docker buildx bake -f docker-bake.hcl cluster --load)
```

### 基础验证

不传参数时，entrypoint 会输出镜像说明和关键工具版本：

```shell
docker run --rm harbor-sh.haivivi.cn/cyclops/cluster:dev
```

查看 Ansible collections：

```shell
docker run --rm --entrypoint ansible-galaxy \
  harbor-sh.haivivi.cn/cyclops/cluster:dev collection list
```

## kubeconfig 注入

`roles/kubectx/tasks/main.yaml` 会执行 `kubectl config use-context`，该命令会写 kubeconfig 的 `current-context`。因此不要直接把宿主机 kubeconfig 只读挂载到 `/root/.kube/config`。

cluster 镜像直接使用容器内的 `KUBECONFIG`。它不会复制 kubeconfig，也不会识别 `KUBECONFIG_SOURCE`。调用方需要先准备一份可写副本，再把 `KUBECONFIG` 指向该副本。

Runner 会读取 `KUBERNETES_KUBECONFIG_PATH`，默认回退到 `data/kube_config.placeholder`，再用 `docker cp` 把文件复制到 cluster 容器内的 `/tmp/cyclops-kubeconfig`，并设置：

```text
KUBECONFIG=/tmp/cyclops-kubeconfig
```

本地手动 `docker run` 时，可以自己准备这个副本：

```shell
cp sample-app-deployer.kubeconfig sample-app-deployer.runtime.kubeconfig
```

```shell
docker run --rm \
  -v "$PWD/sample-app-deployer.runtime.kubeconfig:/tmp/cyclops-kubeconfig:rw" \
  -e KUBECONFIG=/tmp/cyclops-kubeconfig \
  harbor-sh.haivivi.cn/cyclops/cluster:dev \
  ansible-playbook \
  playbooks/sites/sample-app/deploy.yaml \
  -e "deploy=uat cronjob_schedule='*/10 * * * *'"
```

验收 kubeconfig 推荐使用内联凭据或 flattened kubeconfig。若 kubeconfig 引用外部证书文件，或依赖云厂商 exec auth 插件，需要额外挂载对应文件或在镜像中安装对应 CLI。

## Ansible Vault

`.vault_pass` 是本地文件，不应提交到 Git。`.vault_pass.example` 只包含假密码 `demo-vault-password-not-secret`，仅用于 demo 或测试夹具；不要把真实 vault password 写入该文件。

镜像不内置 vault password，也不创建临时占位文件。若 playbook 需要 Ansible Vault，可在运行时挂载 vault password file，并直接设置 `ANSIBLE_VAULT_PASSWORD_FILE`：

```shell
docker run --rm \
  -v "$PWD/sample-app-deployer.runtime.kubeconfig:/tmp/cyclops-kubeconfig:rw" \
  -v ~/.ansible/.vault_pass:/tmp/cyclops-ansible-vault-password:ro \
  -e KUBECONFIG=/tmp/cyclops-kubeconfig \
  -e ANSIBLE_VAULT_PASSWORD_FILE=/tmp/cyclops-ansible-vault-password \
  harbor-sh.haivivi.cn/cyclops/cluster:dev \
  ansible-playbook \
  playbooks/sites/sample-app/deploy.yaml \
  -e "deploy=uat"
```

Runner 默认使用 `data/vault_pass.placeholder`，所以总会复制一个 vault password file 到 cluster 容器内的 `/tmp/cyclops-ansible-vault-password`，并设置：

```text
ANSIBLE_VAULT_PASSWORD_FILE=/tmp/cyclops-ansible-vault-password
```

如果 playbook 需要真实 vault password，再通过 `RUNNER_ANSIBLE_VAULT_PASSWORD_FILE` 覆盖 runner 读取的文件。

本地 `secrets.yaml` 会被 `.dockerignore` 排除，不会打进 runtime image。当前 sample app 测试不依赖这些集群级 secret；如果未来某个 playbook 需要 vault-encrypted 变量，应通过运行时挂载或专门的构建流程注入，而不是把明文或本地 secret 打包进镜像。

## sample-app-next

`sample-app-next` 使用同一个 Helm Chart，只需切换 playbook：

执行 `sample-app-next` 需要 kubeconfig 具备 `sample-app-next-uat` 等目标 namespace 的写权限。若集群准入策略只允许修改 `sample-app-uat`，该 playbook 会被拒绝。

```shell
docker run --rm \
  -v "$PWD/sample-app-deployer.runtime.kubeconfig:/tmp/cyclops-kubeconfig:rw" \
  -e KUBECONFIG=/tmp/cyclops-kubeconfig \
  harbor-sh.haivivi.cn/cyclops/cluster:dev \
  ansible-playbook \
  playbooks/sites/sample-app-next/deploy.yaml
```

卸载：

```shell
docker run --rm \
  -v "$PWD/sample-app-deployer.runtime.kubeconfig:/tmp/cyclops-kubeconfig:rw" \
  -e KUBECONFIG=/tmp/cyclops-kubeconfig \
  harbor-sh.haivivi.cn/cyclops/cluster:dev \
  ansible-playbook \
  playbooks/sites/sample-app-next/uninstall.yaml
```
