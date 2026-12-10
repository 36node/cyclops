# @36node/cyclops-cli

[cyclops](https://github.com/36node/cyclops) 的命令行：把应用发布到 cyclops，部署到各个集群里的 agent。命令行直接调用 cyclops 控制端的 API，不依赖 docker。

## 安装

需要 Node.js 22 或更高版本。

```bash
npm i -g @36node/cyclops-cli
cyclops --help
```

不想全局安装时用 npx：

```bash
npx @36node/cyclops-cli clusters
```

CLI 的版本应当和 cyclops 控制端一致：比控制端旧的 CLI 可能不认识新的参数。

发布 helm 应用（`cyclops release`）时要用本机的 helm 打包 chart，先[安装 helm](https://helm.sh/docs/intro/install/)。其他命令不需要 helm。

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `CYCLOPS_URL` | cyclops 控制端地址，例如 `https://cyclops.example.com` |
| `CYCLOPS_TOKEN` | 访问令牌：个人令牌（`apply`、`secret`）或应用的部署 token（`release`、`deploy`、`secret`） |
| `CYCLOPS_REGISTRY` | 推 chart 的 OCI registry，可代替 `--registry` |
| `CYCLOPS_REGISTRY_PULL` | 集群拉 chart 用的 registry 地址，可代替 `--pull-registry`；和推送地址不同时才需要 |
| `CYCLOPS_REGISTRY_USERNAME`、`CYCLOPS_REGISTRY_PASSWORD` | 设置时会先 `helm registry login`（密码走 stdin） |

## 命令

```text
cyclops apply    按「集群 + 命名空间 + 名称」创建或更新应用并部署（推荐）
cyclops release  读取 .cyclops/，打包推送 chart 并登记版本（旧做法）
cyclops deploy   把已登记的版本部署到集群，默认等待结果（旧做法）
cyclops secret   list / set / delete 应用的 Secret 和命名空间的共享 Secrets；值在本机用目标集群的公钥加密
cyclops clusters 列出集群和 agent 在线状态
```

每个命令的参数见 `cyclops --help`。例子：

```bash
export CYCLOPS_URL=https://cyclops.example.com
export CYCLOPS_TOKEN=<个人令牌>

cyclops apply --cluster k8s-stage --namespace my-ns --name my-app \
  --repository my-org/my-app \
  --chart oci://registry.example.com/my-project/my-chart --chart-version 1.4.0 \
  --values-file deploy/values.yaml --set image.tag=1.4.0
```

Secret 的定位方式和 `apply` 一样。值不写在参数里：在终端里运行会提示输入（不回显），脚本里用管道传。

```bash
# 应用的 Secret
cyclops secret set DB_PASSWORD --cluster k8s-stage --namespace my-ns --app my-app
printf '%s' "$DB_PASSWORD" | cyclops secret set DB_PASSWORD --cluster k8s-stage --namespace my-ns --app my-app
cyclops secret list --cluster k8s-stage --namespace my-ns --app my-app
cyclops secret delete DB_PASSWORD --cluster k8s-stage --namespace my-ns --app my-app

# 不带 --app：命名空间的共享 Secrets；命名空间写成「前缀*」是模式的模板（PR 预览用）
cyclops secret set SHARED_KEY --cluster k8s-stage --namespace my-ns
cyclops secret set SHARED_KEY --cluster k8s-stage --namespace 'my-app-pr-*'
```

用 `.cyclops/` 发布的应用（应用 token）按「应用 id + 集群 + profile」定位：

```bash
printf '%s' "$DB_PASSWORD" | cyclops secret set DB_PASSWORD --app my-app --cluster k8s-uat --profile uat
```

## 在 GitHub Actions 里用

用仓库根目录的 action `36node/cyclops`，它会装上这个 CLI 并执行，输入见[给应用接入 cyclops](https://github.com/36node/cyclops/blob/main/docs/runbooks/onboard-app.md)。

## License

[MIT](https://github.com/36node/cyclops/blob/main/LICENSE)
