# Sample App 集群

## 准备工作

在执行所有操作之前，先进入 cluster 所在的目录

### 安装依赖

```shell
ansible-galaxy install -r requirements.yaml
```

### 添加 k8s config

下面的步骤需要先使用集群管理员 kubeconfig 执行，用于生成一个受限 kubeconfig，context 名称为 `z-aliyun-stage`：

- 允许创建 / 删除 namespace，但只能操作 `sample-app-uat`
- 允许集群范围读取资源，方便 Helm wait 和排查部署状态
- 允许集群范围提交 sample-app Helm chart 需要的写操作，但通过 `ValidatingAdmissionPolicy` 限制只能写入 `sample-app-uat`
- 不允许在其他 namespace 内创建 / 更新 / 删除资源

> 注意：`kubectl auth can-i` 只检查 RBAC，不会检查 `ValidatingAdmissionPolicy`。因为这里授予了集群范围写 RBAC，验证写入限制时需要使用 `--dry-run=server` 发起真实 admission 请求。
> `ValidatingAdmissionPolicy` 的 `operations` 不支持 `PATCH`，patch 请求会作为 `UPDATE` admission 操作被校验；RBAC 中仍然需要保留 `patch` verb 供 Helm 使用。

1. 创建 RBAC 和 `ValidatingAdmissionPolicy`

```shell
kubectl apply -f sample-app-deployer.yaml
```

2. 生成受限 kubeconfig

```shell
bash sample-app-kubeconfig.sh
```
生成kubeconfig文件`sample-app-deployer.kubeconfig`。

3. 使用受限 kubeconfig 执行 playbook

```shell
KUBECONFIG=sample-app-deployer.kubeconfig \
ansible-playbook -i inventories/z-aliyun-stage playbooks/sites/sample-app/deploy.yaml -e "deploy=uat" --check --diff
```

## 执行应用部署

```
ansible-playbook -i inventories/z-aliyun-stage playbooks/sites/sample-app/deploy.yaml -e "cronjob_schedule='*/10 * * * *' deploy=uat"
```
