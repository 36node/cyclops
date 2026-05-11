# Sample App 集群

## 准备工作

在执行所有操作之前，先进入 cluster 所在的目录

### 安装依赖

```shell
ansible-galaxy install -r requirements.yaml
```

### 添加 k8s config

## 执行应用部署

```
ansible-playbook -i inventories/z-aliyun-stage playbooks/sites/sample-app/deploy.yaml -e "cronjob_schedule='*/10 * * * *'"
```
