# 给应用接入 cyclops

推荐的做法是第 0 节：应用仓库的 CI 用个人令牌按名称创建、更新应用并部署，不需要 `.cyclops/`（[ADR-0006](../adr/0006-ci-applies-apps-by-name.md)）。第 1–5 节是旧的 `.cyclops/` 做法，只维护不扩展。

## 0. 用个人令牌按名称部署（推荐）

1. 在 cyclops 的「访问令牌」页签发令牌，勾上 CI 要部署的命名空间（不是你自己的 `u-<账号>` 的，要先请管理员建好并把你加进去）。令牌只显示一次，存进应用仓库的 secret（如 `CYCLOPS_TOKEN`）。
2. CI 自己构建镜像、把 chart 推到 OCI 仓库（cyclops 只记地址和版本）。chart 版本可以是按输入算的指纹（最长 128 个字符）。
3. 第一次：用 `action: create-only` 跑一次，只创建应用、不部署。然后录入 Secrets，再正常部署。在 cyclops 的应用页录，或者用同一个令牌在命令行录：`cyclops secret set DATABASE_URL --cluster k8s-uat --namespace my-team-uat --app my-app`（在终端里会提示输入值，不回显；脚本里用管道传）。不带 `--app` 录的是这个命名空间的共享 Secrets。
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

- `@v0` 跟着 cyclops 的最新发布走；要固定版本就写完整 tag（如 `@v0.3.0`）。action 默认从 npm 装最新的 CLI，控制端版本落后时用 `cli-version` 指定和控制端一致的版本。
- 应用按「集群 + 命名空间 + 名称」找：没有就创建（helm release 名 = 名称），有就更新。名称在命名空间里唯一。
- 应用绑定第一次创建它的代码库。同名应用属于别的代码库（或者是界面上建的）时，这一步失败、应用页上出现提示，在那里选「允许这个代码库部署」后重跑。
- `values-file` 每次都传。cyclops 以上一次传的为基准按键合并：仓库里改了的键覆盖界面，没改的键保留界面上的修改。`set` 每次覆盖。
- chart、版本和合并后的 values 都和在跑的一样时不部署，`status` 输出 `unchanged`。
- `action: delete` 卸载并删除应用（PR 预览用完清理）。

输出：`status`（`succeeded`、`failed`、`timeout`、`pending`、`unchanged`、`saved`、`blocked`、`deleted`、`not-found`）、`deployment-id`、`version`（版本号 `rN`）、`app-url`、`namespace-deleted`（带 `delete-namespace` 时）。

### PR 预览：每个 PR 一个命名空间

每个 PR 部署进自己的命名空间（如 `my-app-pr-22`），PR 关闭时连命名空间一起删（[ADR-0011](../adr/0011-namespace-patterns.md)）。应用可以自带数据库等子 chart，删的时候数据卷一起清掉。

1. 管理员在集群页「命名空间」里新建模式：名称写 `my-app-pr-*`，把 CI 令牌的主人加进去。需要目标集群的 agent 支持命名空间模式（旧 agent 会被拒绝，提示升级）。
2. 在「凭证与 Secrets」里选这个模式（标「模板」），录 PR 应用都要用的共享 Secrets（如数据库密码）和私有仓库的凭证。共享 Secrets 也可以用命令行录：`cyclops secret set DB_PASSWORD --cluster my-cluster --namespace 'my-app-pr-*'`。每次部署到匹配的命名空间前，agent 把它们写进去：仓库凭证按模板覆盖同一个仓库地址，共享 Secrets 只补那边还没有的变量，已有的不改（自带数据库的密码第一次启动就定下了）。
3. 签令牌时勾上 `<集群>/my-app-pr-*`。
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
          namespace: my-app-pr-${{ github.event.pull_request.number }}
          name: my-app
          action: ${{ github.event.action == 'closed' && 'delete' || 'deploy' }}
          delete-namespace: true        # 只在 delete 时生效
          chart: oci://registry.example.com/my-project/my-chart
          chart-version: ${{ needs.build.outputs.chart-version }}
          values-file: deploy/preview.values.yaml
          set: |
            image.tag=${{ github.event.pull_request.head.sha }}
            ingress.host=my-app-pr-${{ github.event.pull_request.number }}.example.com
```

- 第一次部署时 cyclops 自动登记这个命名空间（集群页上标「来自 my-app-pr-*」），agent 建好命名空间、写进模板，然后部署。每个模式同时最多 30 个命名空间，超出时部署失败，先清理已经关闭的 PR。
- `delete-namespace: true` 时，命名空间里没有别的应用就连命名空间一起删（里面的数据卷也会删掉，不能恢复）；不是从模式派生的命名空间只删应用。删命名空间没成功时应用也不删，重跑这一步即可。
- PR 关了又马上重开时，旧命名空间可能还在删除中，部署会报「命名空间正在删除」，稍后重跑。
- CI 没跑成功留下的命名空间，管理员可以在集群页删除（会连集群里的命名空间一起删）。

---

以下是旧的 `.cyclops/` 做法：在应用仓库里写 `.cyclops/`，在 workflow 里加一步。设计见 [应用部署](../architecture/deploy/overview.md)，样例见 [`apps/sample-app`](../../apps/sample-app/README.md)。

前提：目标集群已经[装好 agent](./agent.md) 并显示在线；应用有一个 helm chart；镜像已经由应用自己的 CI 构建并推到集群能拉取的 registry。

## 1. 写 `.cyclops/`

```text
.cyclops/
  cyclops.yaml
  values.yaml
  envs/
    uat.yaml
    prod.yaml
    preview.yaml      # 可选：PR 预览的模板
```

`cyclops.yaml`：

```yaml
type: helm
id: my-app                  # 应用 id：小写字母、数字、-
name: My App
chart: chart                # chart 目录，相对仓库根目录（action 的 dir）
services:                   # 在界面上能看日志、重启、扩缩容的工作负载
  - { name: my-app, type: deployment }   # name 是工作负载在集群里的名字
secrets:                    # 需要的 Secret，只写变量名（见第 3 步）
  - DATABASE_URL
variables:                  # 允许在界面上改的 values
  replicas: { default: 1, overridable: true, label: 副本数 }
```

`services` 里的 `name` 要和 chart 生成的工作负载同名。日志、重启、扩缩容都按这个名字找工作负载，所以 chart 里的名字不要带 release 名（否则每个 profile 的名字都不一样）。

`values.yaml` 是基础 values。`envs/<profile>.yaml` 是每个 profile 的覆盖：

```yaml
# 不写 release / namespace 时都是 <id>-<profile>，如 my-app-prod
values:
  replicas: 3
  ingress:
    host: my-app.example.com
```

values 的优先级：界面上的变量覆盖 > profile > 基础 values（包括 workflow 里用 `set` 传的）。镜像 tag 这类每次构建都变的值不要写进 profile，留给 `set`。

## 2. 签发部署 token

「集群监控」里进任意一个集群，在「接入」页的「应用 token」里填应用 id，勾选这个 token 可以部署到哪些集群（一个应用只有一个 token，重新签发会换掉原来的，所以集群要勾全）。token 只显示一次，存成应用仓库的 secret（下面叫 `CYCLOPS_TOKEN`）。

这个 token 只能发布这一个应用、只能部署到勾选的集群。建议 UAT 和生产各签一个，生产的那个放在受保护的 GitHub environment 里。

## 3. 录入 Secret

`cyclops.yaml` 里声明了 `secrets` 的应用，部署前要先把值录进目标集群，缺任何一个都会被拒绝部署。值只保存在目标集群里，cyclops 看不到（见[应用部署的 Secret 一节](../architecture/deploy/overview.md#secret)）。

- 界面：应用详情页（集群 × profile）的「Secret」一栏。详情页在第一次部署之后才有（失败的也算），所以第一次可以先跑一遍 workflow，看到「缺少 Secret」后再录。只当模板用、自己从不部署的 profile（如下面的 `preview`）没有详情页，用命令行录。
- 命令行：`printf '%s' "$VALUE" | cyclops secret set DATABASE_URL --app my-app --cluster k8s-prod --profile prod`

chart 里这样用：

```yaml
spec:
  template:
    metadata:
      annotations:
        # 只改 Secret 再部署时，这个值会变，Pod 才会重启
        {{- with (.Values.cyclops).secretChecksum }}
        cyclops.36node.com/secret-checksum: {{ . | quote }}
        {{- end }}
    spec:
      containers:
        - name: app
          {{- with (.Values.cyclops).secretName }}
          envFrom:
            - secretRef: { name: {{ . }} }
          {{- end }}
```

## 4. 加 workflow

用本仓库的 action（`36node/cyclops`）。它在 runner 上装 cyclops CLI（npm 包 `@36node/cyclops-cli`）并直接执行，不需要 docker：runner 上没有 Node 22 或更新的版本时会装上 Node 24，发布 chart 要用的 helm 没有时也会装上。

```yaml
jobs:
  deploy:
    runs-on: arc-runners-36node
    steps:
      - uses: actions/checkout@v7

      - uses: 36node/cyclops@v0
        with:
          url: ${{ secrets.CYCLOPS_URL }}
          token: ${{ secrets.CYCLOPS_TOKEN }}
          app: my-app
          cluster: k8s-uat
          profile: uat
          version: 1.4.0-${{ github.run_number }}
          set: |
            image.tag=${{ github.sha }}
          registry: harbor.36node.com/my-project
          registry-username: ${{ secrets.HARBOR_USERNAME }}
          registry-password: ${{ secrets.HARBOR_PASSWORD }}
```

这一步做两件事：把 `.cyclops/` 和 chart 发布成版本 `version`（chart 推到 `registry`），再让 `cluster` 里的 agent 部署 `profile`，等到有结果。失败时这一步失败，日志里有 helm 的输出。

### 输入

| 输入 | 说明 |
| --- | --- |
| `url`、`token` | cyclops 的地址和应用的部署 token |
| `app`、`cluster`、`profile` | 应用 id、目标集群 id、profile |
| `action` | `deploy`（默认）或 `uninstall` |
| `version` | 版本号：字母、数字、`.`、`+`、`-`，最长 63 个字符。不是 semver 时 chart 版本会转成 `0.0.0-<版本号>`。不填时部署最新发布的版本，不发布新版本 |
| `publish` | 默认 `true`：部署前先发布 `version`。部署一个已经发布过的版本时设为 `false` |
| `set` | 发布时覆盖的基础 values，每行一个 `key=value` |
| `alias` | 把 `profile` 做成这个已有 profile 的副本，见下面的 PR 预览 |
| `dir` | `.cyclops/` 所在的目录，默认仓库根目录 |
| `registry`、`registry-username`、`registry-password` | 推 chart 的 OCI registry |
| `wait` | 默认 `true`。`false` 时下发后立即返回 |
| `if-deployed` | 卸载时，从没部署过不算失败。默认 `true` |
| `cli-version` | CLI（npm 包 `@36node/cyclops-cli`）的版本，默认最新版本。应当和 cyclops 控制端的版本一致：比控制端旧的 CLI 可能不认识 action 传的参数 |
| `cli-path` | 用本地构建的 CLI（如 `apps/cli/dist/index.js`）代替 npm 包。cyclops 仓库自己的 CI 和 e2e 用，应用仓库不用填 |

输出：`deployment-id`、`version`、`status`（`succeeded`、`failed`、`timeout`、`pending`、`not-deployed`）。

### 生产：部署已经验证过的版本

UAT 发布过的版本可以原样部署到生产，不重新打包：

```yaml
      - uses: 36node/cyclops@v0
        with:
          url: ${{ secrets.CYCLOPS_URL }}
          token: ${{ secrets.CYCLOPS_PROD_TOKEN }}
          app: my-app
          cluster: k8s-prod
          profile: prod
          version: ${{ inputs.version }}
          publish: false
```

也可以不走 workflow：在 cyclops 的应用详情页上选版本部署、回滚。

### PR 预览：每个 PR 一个实例

写一个 `envs/preview.yaml` 当模板，用 `alias` 给每个 PR 复制出一个 profile。release 和 namespace 是 `<id>-pr-<编号>`，Secret 由 agent 在集群里从 `preview` 的目标复制，不用每个 PR 录一遍（所以要先给 `preview` 录好）。

```yaml
      - uses: 36node/cyclops@v0
        with:
          # url、token、app、cluster、registry 同上
          profile: pr-${{ github.event.pull_request.number }}
          alias: preview
          version: 0.0.0-pr-${{ github.event.pull_request.number }}.${{ github.run_number }}
          set: |
            image.tag=${{ github.event.pull_request.head.sha }}
            ingress.host=my-app-pr-${{ github.event.pull_request.number }}.example.com
```

PR 关闭时卸载（`on: pull_request: types: [closed]`）：

```yaml
      - uses: 36node/cyclops@v0
        with:
          action: uninstall
          url: ${{ secrets.CYCLOPS_URL }}
          token: ${{ secrets.CYCLOPS_TOKEN }}
          app: my-app
          cluster: k8s-uat
          profile: pr-${{ github.event.pull_request.number }}
```

profile 名会用作 release 和 namespace，只能是小写字母、数字和 `-`。用分支名时要先转换（本仓库 `ci.yml` 的「Resolve deploy name」一步有现成的写法）。

## 5. 排查

| 现象 | 原因 |
| --- | --- |
| `401` / `403` | token 不对；或 token 不是这个应用的；或签发时没有勾选这个集群 |
| 「集群 … 的 agent 不在线」 | 看 [agent 手册](./agent.md#7-排查) |
| 「缺少 Secret：…」 | 第 3 步没有录全 |
| 「… 已经属于应用 …」 | profile 里的 release / namespace 和别的应用撞了 |
| 拒绝接管已有的 release | 集群里已经有同名的 helm release，不是 cyclops 装的。迁移办法见 [agent 手册](./agent.md#4-agent-能做什么不能做什么) |
| 部署成功但 Pod 没起来 | action 只等到 helm 执行完。在 cyclops 的应用详情页看实例状态和日志 |
