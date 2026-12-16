# 给应用接入 cyclops

应用仓库的 CI 用个人令牌按名称创建、更新应用并部署。Action 可以读取目标目录，也支持显式参数。见 [ADR-0006](../adr/0006-ci-applies-apps-by-name.md)。

## 用个人令牌按名称部署

1. 点击 Cyclops 侧栏左下角的账户头像，选择「访问令牌」。签发时勾上 CI 要部署的命名空间（使用个人 `u-<账号>` 以外的命名空间时，先请管理员建好并把你加进去）。令牌只显示一次，存进应用仓库的 secret（如 `CYCLOPS_TOKEN`）。
2. CI 自己构建镜像、把 chart 推到 OCI 仓库（cyclops 只记地址和版本）。chart 版本可以是按输入算的指纹（最长 128 个字符）。
3. 第一次：用 `action: create-only` 跑一次，只创建应用、不部署。然后录入 Secrets，再正常部署。在 cyclops 的应用页录，或者用同一个令牌在命令行录：`cyclops secret set DATABASE_URL --cluster k8s-uat --namespace my-team-uat --app my-app`（在终端里会提示输入值，不回显；脚本里用管道传）。`--app` 必填，共享 Secrets 已取消。
4. 每次 CI：

```yaml
jobs:
  deploy:
    runs-on: arc-runners-36node
    strategy:
      matrix:
        app: [web-uat, api-uat]   # 一个仓库部署多个应用：每个应用调用一次
    steps:
      - uses: actions/checkout@v7
      - uses: 36node/cyclops@v0
        with:
          url: ${{ secrets.CYCLOPS_URL }}
          token: ${{ secrets.CYCLOPS_TOKEN }}
          cluster: k8s-uat
          namespace: my-team-uat
          name: ${{ matrix.app }}
          chart: oci://harbor.36node.com/my-project/my-chart
          chart-version: ${{ needs.build.outputs.chart-version }}
          values-file: deploy/${{ matrix.app }}.values.yaml
          set: |
            image.tag=${{ needs.build.outputs.image-tag }}
```

生产 workflow 用 `workflow_dispatch` 手动选择已发布的 chart 版本。把目标写入 `.cyclops/prod/env.yaml`，把普通 Helm values 写入同目录的 `values.yaml`。

```yaml
cluster: k8s-prod
namespace: my-team-prod
name: my-app
```

部署步骤传 `target: prod`，Action 会解析目录并调用 CLI。

```yaml
- uses: 36node/cyclops@v0
  with:
    url: ${{ secrets.CYCLOPS_URL }}
    token: ${{ secrets.CYCLOPS_TOKEN }}
    target: prod
    chart-version: ${{ inputs.version }}
```

已登记的应用可以沿用 chart 地址。第一次创建时额外传 `chart`。本地 CLI 使用 `deploy --name` 并显式传 `--cluster`、`--namespace`、`--chart-version` 和 `--values-file`。

- `@v0` 跟着 cyclops 的最新发布走；要固定版本就写完整 tag（如 `@v0.3.0`）。action 默认从 npm 装最新的 CLI，控制端版本落后时用 `cli-version` 指定和控制端一致的版本。
- 应用按「集群 + 命名空间 + 名称」找：没有就创建（helm release 名 = 名称），有就更新。名称在命名空间里唯一。
- 部署权限取决于个人令牌和目标命名空间的权限。本地可以执行 `cyclops deploy --name …`，`--repository` 可选，只记作部署来源。
- `values-file` 每次都传。cyclops 以上一次传的为基准按键合并：仓库里改了的键覆盖界面，没改的键保留界面上的修改。`set` 每次覆盖。
- chart、版本和合并后的 values 都和在跑的一样时不部署，`status` 输出 `unchanged`。
- `action: delete` 卸载并删除应用（PR 预览用完清理）。

资源名称由 chart 决定。接管独立命名空间中的应用时可以沿用现有资源名称。部署仍然只允许目标命名空间内的资源，并检查现有 Helm release 的管理归属。

输出：`status`（`succeeded`、`failed`、`timeout`、`pending`、`unchanged`、`saved`、`deleted`、`not-found`）、`deployment-id`、`version`（版本号 `rN`）、`app-url`。

### PR 预览：固定命名空间，每个 PR 一个应用

使用固定命名空间 `my-app-pr`，应用名包含 PR 编号；关闭时 `action: delete` 清理应用、所属 PVC 和 Secrets，保留命名空间。见 [ADR-0014](../adr/0014-app-secrets-registry-credentials-and-deletion.md)。

1. 管理员登记 `my-app-pr`，设置归属账号，并给 CI 令牌主人访问权限。
2. 归属账号在「仓库凭证」录入默认凭证；应用自己的 Secrets 用 `--app` 分别录入，不使用共享变量。
3. 签令牌时限定到 `<集群>/my-app-pr`。
4. workflow：

```yaml
on:
  pull_request:
    types: [opened, synchronize, reopened, closed]

jobs:
  preview:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: 36node/cyclops@v0
        with:
          url: ${{ secrets.CYCLOPS_URL }}
          token: ${{ secrets.CYCLOPS_TOKEN }}
          cluster: my-cluster
          namespace: my-app-pr
          name: my-app-pr-${{ github.event.pull_request.number }}
          action: ${{ github.event.action == 'closed' && 'delete' || 'deploy' }}
          chart: oci://registry.example.com/my-project/my-chart
          chart-version: ${{ needs.build.outputs.chart-version }}
          values-file: deploy/preview.values.yaml
          set: |
            image.tag=${{ github.event.pull_request.head.sha }}
            ingress.host=my-app-pr-${{ github.event.pull_request.number }}.example.com
```

- PR 共用命名空间时，chart 资源名应带上 release 前缀，避免不同 PR 的服务和卷冲突。
- agent 离线或清理失败时保留应用记录，修复后重跑删除。删除不可恢复，不能靠重新打开 PR 恢复数据。
- 关于卷和 Secret 的清理规则，见[升级指引](./deploy-simplification.md)。


## 排查

| 现象 | 原因 |
| --- | --- |
| `401` / `403` | 检查个人令牌是否有效、是否授权目标集群和命名空间 |
| 「集群 … 的 agent 不在线」 | 看 [agent 手册](./agent.md#7-排查) |
| 「缺少 Secret：…」 | 第 3 步没有录全 |
| 「… 已经属于应用 …」 | 目标 Helm release 已归属另一个应用 |
| 拒绝接管已有的 release | 集群里已经有同名的 helm release，不是 cyclops 装的。迁移办法见 [agent 手册](./agent.md#4-agent-能做什么不能做什么) |
| 部署成功但 Pod 没起来 | action 只等到 helm 执行完。在 cyclops 的应用详情页看实例状态和日志 |
