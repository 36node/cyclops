# @36node/cyclops-cli

[cyclops](https://github.com/36node/cyclops) 的命令行：用目标集群的 agent 部署已发布的 OCI Helm chart。命令行直接调用 cyclops 控制端的 API，不依赖 docker。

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


## 环境变量

| 变量 | 说明 |
| --- | --- |
| `CYCLOPS_URL` | cyclops 控制端地址，例如 `https://cyclops.example.com` |
| `CYCLOPS_TOKEN` | Cyclops 的个人令牌。部署和应用 Secret 操作使用该令牌 |

## 命令

```text
cyclops deploy --name  按「集群 + 命名空间 + 名称」创建或更新应用并部署
cyclops secret   list / set / delete 应用的 Secret（必须指定 --app）；值在本机用目标集群的公钥加密
cyclops clusters 列出集群和 agent 在线状态
```

每个命令的参数见 `cyclops --help`。例子：

```bash
export CYCLOPS_URL=https://cyclops.example.com
export CYCLOPS_TOKEN=<个人令牌>

cyclops deploy --cluster k8s-stage --namespace my-ns --name my-app \
  --chart oci://registry.example.com/my-project/my-chart --chart-version 1.4.0 \
  --values-file deploy/values.yaml --set image.tag=1.4.0
```

CLI 按名称部署时使用显式参数。GitHub Action 的 `target` 输入可读取 `.cyclops/<target>/env.yaml` 和 `values.yaml`。

可以用 `--repository <owner/name>` 记录部署来源。部署权限取决于个人令牌的范围与账号对目标命名空间的权限。

Secret 按集群、命名空间和应用名定位。值不写在参数里：在终端里运行会提示输入（不回显），脚本里用管道传。

```bash
# 应用的 Secret
cyclops secret set DB_PASSWORD --cluster k8s-stage --namespace my-ns --app my-app
printf '%s' "$DB_PASSWORD" | cyclops secret set DB_PASSWORD --cluster k8s-stage --namespace my-ns --app my-app
cyclops secret list --cluster k8s-stage --namespace my-ns --app my-app
cyclops secret delete DB_PASSWORD --cluster k8s-stage --namespace my-ns --app my-app

```

## 在 GitHub Actions 里用

用仓库根目录的 action `36node/cyclops`，它会装上这个 CLI 并执行，输入见[给应用接入 cyclops](https://github.com/36node/cyclops/blob/main/docs/runbooks/onboard-app.md)。

## License

[MIT](https://github.com/36node/cyclops/blob/main/LICENSE)
