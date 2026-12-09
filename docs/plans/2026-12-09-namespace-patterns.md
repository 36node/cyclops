# 按模式登记的命名空间：每个 PR 部署到自己的命名空间

> 状态：已实施（2026-12-10），决策见 [ADR-0011](../adr/0011-namespace-patterns.md)（0009 已被一个未合并的分支占用）。「拍板记录」四项都按推荐做法。
> 依据：[ADR-0004](../adr/0004-app-is-a-chart-in-a-namespace.md)（命名空间是隔离和权限的单位、命名空间级 Secret）、[ADR-0006](../adr/0006-ci-applies-apps-by-name.md)（CI 用个人令牌按名称部署）、[ADR-0003](../adr/0003-k8s-only-action-trigger-secrets.md) 第 4 条（值在录入处用集群公钥加密，cyclops 不存）。
> 起因：应用仓库要把每个 PR 部署进自己的命名空间（如 `my-app-pr-22`），PR 关闭时连命名空间一起删掉。每个 PR 的应用自带数据库等子 chart，要从命名空间的共享 Secrets 读密码，从仓库凭证拉私有 chart 和镜像。现在命名空间要管理员逐个登记，令牌范围是固定列表，共享 Secrets 和仓库凭证也要逐个命名空间录，PR 一开就要人工介入。

## 这次定下的

| 事项 | 做法 |
| --- | --- |
| 模式 | 管理员在集群页登记 `前缀*`，如 `my-app-pr-*`：只允许一个 `*` 且在末尾，前缀以 `-` 结尾，不能以 `u-` 开头。带账号列表，和共享命名空间一样管理 |
| 派生命名空间 | 账号（或令牌）第一次部署到一个匹配模式、还没登记的命名空间时自动登记，记下来自哪个模式。能用它的账号跟着模式走（模式加减账号，派生的同时生效） |
| 令牌范围 | 可以写 `集群/前缀*`；`locate()` 和查部署结果的权限判断按模式匹配 |
| 模板 | 模式上可以录共享 Secrets 和仓库凭证。值照旧在浏览器里用集群公钥加密，agent 解开后存在自己所在命名空间的 Secret 里；部署到派生命名空间前，agent 把模板写进去 |
| 模板改了之后 | 推荐：仓库凭证每次部署按模板覆盖（同一个仓库地址）；共享 Secrets 每次部署只补缺的键，已有的键不改 |
| 删除 | `DELETE /api/deploy/apps/apply` 加 `deleteNamespace: true`：命名空间是从模式派生的、删完后里面没有别的应用时，agent 删掉整个命名空间（含 PVC），再删登记。action 加 `delete-namespace`，CLI 加 `--delete-namespace` |
| 上限 | 推荐每个模式同时最多 30 个派生命名空间，超出时拒绝部署 |

## 现状和缺口

| | 现在 | 要变成 |
| --- | --- | --- |
| 登记 | `ClusterNamespace`：个人命名空间自动登记，共享命名空间由管理员逐个建 | 加上模式，以及从模式派生、自动登记的命名空间 |
| 令牌范围 | `UserToken.namespaces` 是 `集群/命名空间` 的列表，`includes` 判断（`apply.ts` 的 `locate()` 和 `assertTokenCanSeeApp` 两处） | 允许 `集群/前缀*`，按匹配判断 |
| 命名空间级 Secret | 按「集群 × 命名空间」录，`NamespaceSecret` 只记名字；值在命名空间里的 `shared-secrets` / `cyclops-registry-credentials` | 模式上也能录，作为模板；派生命名空间部署前由 agent 写入 |
| 删除应用 | 卸载 release、删记录，命名空间留着 | 可选删掉派生命名空间 |

读代码时确认的约束：

1. **cyclops 不能存密文以后重放。** 信封里有录入时间，agent 只接受 10 分钟内录入的（`SECRET_MAX_AGE_MS`），所以模板的值只能留在集群里，由 agent 复制。
2. **agent 自己的命名空间在保护名单里**（`POD_NAMESPACE` 加进了 `protectedNamespaces`），cyclops 不能把指令的 target 指过去。模板指令要另走一个字段，由 agent 自己决定存在哪里。
3. **新建命名空间时 default 服务账号要过一会儿才出现。** `linkImagePull` 现在遇到这种情况直接跳过、留到下次部署。每个 PR 的第一次部署都是新命名空间，这会变成常态：私有镜像第一次一定拉不到。要改成等它出现（有上限地重试）。
4. **旧 PR 预览（`.cyclops/` 的 `copyFrom`）的先例是只补缺的变量**，不覆盖已有的。

## 方案

### 1. 数据

- 新表 `NamespacePattern`：`environmentId`、`prefix`（不含 `*`）、`accounts`、`createdBy`、`createdAt`，主键 `(environmentId, prefix)`。单独建表而不是给 `ClusterNamespace` 加一种 kind：模式不是能部署的命名空间，放进 `ClusterNamespace` 会漏进 `listUsableNamespaces` 和各处的命名空间选择器。
- `ClusterNamespace` 加 `pattern String?`（来自哪个模式的前缀）。派生的命名空间 `kind = SHARED`、`accounts` 为空，能不能用看模式的 `accounts`。
- 模板的登记沿用 `NamespaceSecret`，`namespace` 列写 `前缀*`（如 `my-app-pr-*`），只记名字、用户名、修改人和时间。
- migration 只加表和可空列，按 [ADR-0010](../adr/0010-prisma-migrate-deploy.md) 提交 SQL。

### 2. 规则

- **模式语法**：`^[a-z0-9]([a-z0-9-]*-)\*$`，前缀至少 3 个字符、以 `-` 结尾、不以 `u-` 开头。同一个集群里的模式前缀不能互为前缀（`a-*` 和 `a-b-*` 不能同时存在），匹配时就不会有歧义。
- **匹配**：名字以前缀开头，剩下的部分非空，整个名字符合 `nameSchema`（≤63 个字符）。已经单独登记的命名空间不受模式影响（精确登记优先）。
- **权限**：账号能用的命名空间 = 个人的 + `accounts` 里有他的 + 派生自他能用的模式的。`listUsableNamespaces` 照这个算；还没派生出来的命名空间不在列表里（界面上新建应用时也看不到模式，只有 CI 会用到它——界面上要部署到 PR 命名空间的场景没有）。
- **令牌**：范围里可以写 `集群/前缀*`，签发页把账号能用的模式也列出来供勾选。不勾选（= 全部）时也包括模式。判断抽成一个函数 `tokenAllows(actor, cluster, namespace)`，`locate()` 和 `assertTokenCanSeeApp` 都用它。
- **自动登记的时机**：只在 apply 要创建应用时登记（`findOrCreate` 走到创建那一步之前），不放在 `locate()`：删除和 not-found 的调用也走 `locate()`，放在那里会把刚删掉的命名空间又登记回来。`locate()` 对还没登记、但匹配模式的命名空间只做权限判断。
- **上限**：登记前数一下这个模式已有的派生命名空间，达到上限就拒绝（`NamespaceForbiddenError`，提示先清理已关闭的 PR）。并发下可能多出一两个，不做严格保证。
- **保留名**：管理员新建共享命名空间时，名字不能落在已有模式里（会和派生的冲突）；新建模式时，已经单独登记的、匹配这个模式的命名空间保持原样。

### 3. 模板：值怎么到派生命名空间

```text
录入（浏览器）── 用集群公钥加密，AAD 的 namespace = "my-app-pr-*" ──▶ cyclops（只转发）
   ──▶ agent：解开，写进自己命名空间里的 Secret（按模式各一份 shared、一份 registry）

部署到 my-app-pr-22（deploy 指令带 namespaceTemplate: "my-app-pr-"）
   ──▶ agent：建命名空间 → 套模板 → 等 default 服务账号 → 登记拉镜像凭证 → 部署前检查（拉 chart 要用凭证）→ helm
```

- **加密上下文**：`sharedSecretContext(envId, "my-app-pr-*", name)` / `registryCredentialContext(...)`。模式里的 `*` 不会出现在真实命名空间名里，所以给模板的密文挪不到具体命名空间，反过来也不行。
- **协议**：`shared.set`、`shared.delete`、`registry.set`、`registry.delete`、`namespace.secrets` 加可选字段 `template: "<前缀>"`。带上时 target 的 namespace 填一个固定占位值，agent 不按它找命名空间，而是操作自己命名空间里的模板 Secret（名字里带前缀的短哈希，前缀本身写在注解里），也因此不会被保护名单拦下——保护名单防的是 cyclops 指向任意命名空间，这里存在哪由 agent 决定。
- **deploy 指令**加可选字段 `namespaceTemplate: "<前缀>"`，cyclops 对派生命名空间里的应用一律带上（CI 和界面部署都走 `dispatchRevision`）。agent 在 `installChart` 里 `ensureNamespace` 之后、`syncImagePull` 和 `assertPolicy` 之前套模板。
- **套模板的语义**：
  - 仓库凭证：模板里有的仓库地址，按模板覆盖到命名空间里（机器人账号轮换后，下一次部署就跟上）；命名空间里另外录的地址不动。
  - 共享 Secrets：只补命名空间里没有的键，已有的不改（应用自带的数据库第一次启动就把密码定下了，模板改了密码再覆盖过去，应用就连不上自己的库）。
  - 模板里删掉的键、地址，不从派生命名空间删。
  - 模板改了不主动推送，等各派生命名空间下一次部署。
- **派生命名空间自己的「凭证与 Secrets」页**照常可以看、可以改，页面上注明「来自模式 my-app-pr-*，部署前会按模板补齐」。
- **模板谁能改**：模式的账号（和共享命名空间一样，有权限用就有权限录）。管理员在集群页也能进。
- **agent 版本**：旧 agent 会忽略 `namespaceTemplate`（zod 默认去掉不认识的字段），部署照样成功，只是没有 Secrets，问题会藏起来。所以 agent 在 presence 里上报能力（`features`，这次是 `namespace-patterns`；agent 自报的版本号是写死的，不可靠），cyclops 对带模板的部署、模板指令和删除命名空间先检查它，没有就拒绝并提示升级 agent。Environment 加一列 `agent_features` 存它。模板指令和 `namespace.delete` 旧 agent 本来就不认识，会直接报指令校验失败。

### 4. 删除命名空间

- 接口：`DELETE /api/deploy/apps/apply` 的请求体加 `deleteNamespace?: boolean`（默认 false）。删除仍是两段式（先卸载，返回 `uninstalling`；CLI 等卸载结束后再调一次）。两次调用都带这个参数，只在第二段（应用已卸载或从没部署）生效。
- 条件（cyclops 判断）：命名空间是从模式派生的（`pattern` 不为空），而且除了这个应用没有别的应用。不满足时照常只删应用，结果里 `namespace: "kept"` 并说明原因，不报错。
- 顺序：先让 agent 删命名空间，成功后再删应用记录、命名空间登记和这个命名空间的 `NamespaceSecret` 登记。agent 失败时什么都不删，CI 重跑可以接着来；如果反过来先删记录，失败后重试只会得到 not-found，命名空间就永远留下了。
- 应用已经不在（not-found）但带了 `deleteNamespace`：命名空间是派生的、里面没有应用时也删，CI 重跑能补上上一次没删成的。
- agent 侧再核一遍（新指令 `namespace.delete`）：命名空间带 cyclops 的管理标签、不在保护名单、`helm list -n` 为空（库里看不到旧 `.cyclops/` 路子装的 release），都满足才 `kubectl delete namespace --wait=false`（等它删完会超过请求的超时）。
- 结果：`RemoveResult` 加 `namespace: "deleted" | "kept" | null`。action 输出加 `namespace-deleted`。
- PR 关闭后很快又重开：命名空间还在 Terminating 时，agent 建命名空间会失败。`ensureNamespace` 遇到 Terminating 报清楚（「命名空间正在删除，稍后重试」），不报 helm 的原始错误。

### 5. 界面

- 集群页「命名空间」标签页：新建时可以选「命名空间」或「模式」。列表里模式单独一组，显示账号和已派生的数量；派生的命名空间显示「来自 my-app-pr-*」。删除模式要先没有派生的命名空间。
- 删除派生命名空间的登记（里面没有应用时）同时让 agent 删掉集群里的命名空间，检查和第 4 节一样：用来清理 PR 关闭时 CI 没跑成功留下的。共享命名空间的删除不变（只删登记）。
- 「凭证与 Secrets」页：命名空间选择器里加上账号能用的模式（标「模板」），录入流程不变，只是加密上下文和指令带 `template`。
- 「访问令牌」页：范围的勾选项里加上模式。

### 6. action 和 CLI

- `action.yml`：新输入 `delete-namespace`（默认 `false`），只在 `action: delete` 时有意义；新输出 `namespace-deleted`。
- CLI：`cyclops apply --action delete --delete-namespace`，两次 DELETE 都带上。

用法（runbook 里写这一段，示例用通用名字）：

```yaml
on:
  pull_request:
    types: [opened, synchronize, reopened, closed]
jobs:
  preview:
    steps:
      - uses: 36node/cyclops@main
        with:
          url: ${{ secrets.CYCLOPS_URL }}
          token: ${{ secrets.CYCLOPS_TOKEN }}      # 范围含 <集群>/my-app-pr-*
          cluster: my-cluster
          namespace: my-app-pr-${{ github.event.pull_request.number }}
          name: my-app
          action: ${{ github.event.action == 'closed' && 'delete' || 'deploy' }}
          delete-namespace: true
          chart: oci://registry.example.com/my-project/my-chart
          chart-version: ${{ needs.build.outputs.chart-version }}
          values-file: deploy/preview.values.yaml
          set: |
            image.tag=${{ github.event.pull_request.head.sha }}
            ingress.host=my-app-pr-${{ github.event.pull_request.number }}.example.com
```

## 拍板记录（2026-12-10，均按推荐）

1. **模板改了之后，已有的派生命名空间怎么办。** 推荐：仓库凭证每次部署按模板覆盖，共享 Secrets 每次部署只补缺的键。另两种：都只在第一次部署时复制一次（最简单，改模板只影响新开的 PR）；都每次覆盖（模板永远是准的，但改数据库密码会让已有 PR 连不上自己的库）。
2. **每个模式最多多少个派生命名空间。** 推荐 30（同时开着的 PR 一般远少于这个数；防止令牌泄露或 CI 写错时无限建命名空间）。也可以做成模式上的一个设置。
3. **`deleteNamespace` 能删哪些命名空间。** 推荐只删从模式派生的。也可以放宽到管理员登记的共享命名空间（风险是 CI 一个参数就能删掉 UAT 的整个命名空间和数据）。
4. **谁能改模板。** 推荐模式的账号（和共享命名空间一致）。另一种是只有管理员能改。

## 实施步骤

1. ADR-0011；`packages/db` 加表、加列和 migration。
2. `@repo/agent-protocol`：模式的 schema 和匹配函数、模板字段、`namespace.delete` 指令、deploy 的 `namespaceTemplate`。
3. agent：模板存储（自己命名空间里的 Secret）、套模板、等 default 服务账号、`namespace.delete`、Terminating 的提示；单元测试。
4. services：`namespace.ts`（模式的增删改、权限、自动登记、上限）、`user-token.ts`（范围支持模式）、`apply.ts`（`tokenAllows`、自动登记、`deleteNamespace`）、`namespace-secret.ts`（模板作用域）、`app.ts`（deploy 指令带模板、检查 agent 版本）；单元测试。
5. admin：集群页的模式、凭证页的模板、令牌页的模式；API 路由的入参。
6. CLI、`action.yml`。
7. 文档：ADR、`docs/runbooks/onboard-app.md`、`docs/specs/current/apps/index.md`、`docs/glossary.md`（模式、派生命名空间）。
8. `just check`；在本地集群上走一遍：登记模式 → 录模板 → 用令牌部署到两个派生命名空间 → 删除其中一个连命名空间。

## 验证

- 单元测试：模式语法和匹配（含互为前缀、`u-`、超长）、令牌范围匹配、自动登记只在创建时发生、上限、删除的各个分支（派生且最后一个 / 还有别的应用 / 非派生 / not-found 补删 / agent 失败不删记录）、agent 套模板的两种语义、等服务账号、`namespace.delete` 的三道检查。
- 本地 e2e：上面第 8 步，另外确认 Pod 第一次就拉到了私有镜像、应用从 `shared-secrets` 读到了值。

## 上线（需要用户来做）

1. 合并后发版：admin、db（migration）、agent、cli。
2. 目标集群的 agent 升级到新版本（cyclops 会拒绝往派生命名空间部署，直到 agent 升级）。
3. 管理员在集群页登记模式、加账号，在「凭证与 Secrets」里给模式录模板。
4. 应用仓库的令牌重签（范围加上模式），PR workflow 按 runbook 改。

## 后续（不在这个 PR）

- PR 关闭时 CI 没跑成功留下的派生命名空间：这次只能在集群页手动删，以后可以按最后部署时间自动清理。
- 模板改了之后「同步到全部派生命名空间」的按钮。
- 模式上配置上限、默认 values（如按 PR 编号生成域名）。
