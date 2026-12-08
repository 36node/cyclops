# 应用仓库的 CI 直接创建、部署应用

> 状态：已实施（2026-12-07），决策见 [ADR-0006](../adr/0006-ci-applies-apps-by-name.md)。
> 依据：[ADR-0004](../adr/0004-app-is-a-chart-in-a-namespace.md)（应用 = 命名空间里的一个 chart）、[ADR-0003](../adr/0003-k8s-only-action-trigger-secrets.md) 第 3 条（部署由 GitHub Action 触发）、[ADR-0005](../adr/0005-no-built-in-registry.md)（cyclops 不碰仓库）。本方案部分取代 ADR-0004 第 1、2 条，要另写一份 ADR（见「实施步骤」）。
> 起因：mekong-next 要让浦东 UAT、崇明 UAT 在每次 main 合并后自动更新各组件的镜像 tag 并部署，不再在界面上手工点，同时把旧 cyclops 的 webhook + playbook 链路换掉。

## 这次定下的

| 事项 | 做法 |
| --- | --- |
| 应用从哪来 | 界面和 CI 都能创建。CI 部署一个还不存在的应用时直接创建，从没部署过也行 |
| 怎么找到应用 | 「集群 + 命名空间 + 名称」。CI 不用知道 `app_xxxxxx` 这样的 id |
| 名称 | **在一个集群的一个命名空间里唯一**，不再允许重名。新应用的 helm release 名就是名称，不再加 id 后缀 |
| 凭证 | **个人令牌**：在用户设置里签发，一个人可以有多个；能部署到这个人的个人命名空间 `u-<账号>` 和他有权限的共享命名空间 |
| 名称撞了 | 应用已经存在、但绑定的代码库和这次的不同：**拦下，不部署**，在 cyclops 里提醒，等用户处理 |
| values | CI 每次都可以改，界面上也可以改，应用也可能不经过 CI 部署：按键三方合并（第 4 节） |
| 一个仓库多个应用 | 一个令牌、每个应用调一次 action（第 10 节） |
| mekong-next | 浦东 UAT、崇明 UAT 都放共享命名空间 `mekong-uat`；`admin` 账号能看到所有命名空间；stargate 先复用已有的 |

ADR-0004 写的「应用在界面上创建」来自 12-04 那次改版的目标（按设计稿做新建页，不再要求仓库有 `.cyclops/`），界面只是当时的手段，模型本身不要求从界面创建。真正把创建绑在界面上的只有两处实现：id 在创建前随机生成、名称可以重名，CI 找不到「自己的那个应用」；签 token 只有运维能做，范围也是按应用定的。本方案把这两处改掉。

## 目标

1. 应用仓库的 GitHub Actions 用个人令牌调一次 action，就能把一个 chart 以某个名称部署到某个命名空间：不存在就创建，存在就更新 chart 版本和 values 里的几个键，然后部署，等到结果。
2. 同一个名称被两个代码库争用时不互相覆盖，而是停下来让人决定。
3. CI 的改动进入应用的 values 和部署记录：界面上看得到，回滚回得去，下次在界面上部署也不会丢。
4. 这条路能覆盖 `.cyclops/` 现在做的事（包括 PR 预览），`.cyclops/` 以后可以退役。

## 现状和缺口

| | 现在 | 要变成 |
| --- | --- | --- |
| 创建应用 | 只有界面（`createApp` 要登录的账号） | 界面，或 CI 用个人令牌 |
| 应用的标识 | `app_xxxxxx`（随机，创建前生成）；名称可重名 | 「集群 + 命名空间 + 名称」唯一；id 只在内部用（数据库、`Release.appId`、页面地址） |
| release 名 | `<名称>-<id 后 6 位>` | 新应用就是名称；已有应用不变（helm release 不能改名） |
| CI 凭证 | `AppToken`：按 `.cyclops/` 的应用 id 签、带集群列表，只有运维能签 | 个人令牌，签在用户名下，按命名空间权限生效 |
| CI 能调的接口 | `.cyclops/` 的发布和部署 | 新增「创建或更新并部署」，加上删除 |
| 应用记不记来源 | 不记 | 记绑定的代码库（`owner/name`） |

读代码时还发现几处要一并处理的问题：

1. **`.cyclops/` 的 token 能伸进界面应用**（读代码得出，没有实测）。如果给 `app-xxxxxx` 这样的 key 签一个 `AppToken`，它能经 `POST /api/deploy/releases` 改写这个应用的部署记录（包括 release 名和命名空间），绕出命名空间的限制。处理：`createRelease` 和通用的 `POST /api/deploy/deployments` 一律拒绝属于界面应用的 key，不论用什么 token。
2. **版本号生成有竞争。** `deployApp` 先 `count + 1` 算出 `rN`，再 `upsert` 写 `Release`，之后才检查有没有进行中的部署。CI 遇到两次接连的合并时，后一次会改写前一次正在部署的记录。
3. **chart 版本号最多 63 个字符**（`services/deploy/app.ts` 和应用页的 `versions-panel.tsx` 各有一处）。mekong-next 的不可变 chart 版本 `0.0.0-input-<sha256>` 有 76 个字符。agent 只把版本号传给 `helm --version`，不写进标签，所以放宽只涉及控制端这两处。
4. **界面上保存 values 是后写的覆盖先写的。** 一个开了很久的标签页保存时，会把 CI 刚设的 tag 改回去。

## 方案

### 1. 个人令牌

- **签发**：用户设置里的「访问令牌」。每个令牌有名称（如 `mekong-next CI`）、过期时间（默认 90 天，可以选不过期）、可选的命名空间范围。所有账号都能签，明文只显示一次，可以吊销。列表上显示最后一次使用的时间和来源仓库。
- **权限**：令牌代表签发它的人，但**每次调用时实时判断**：能部署到哪些命名空间，按这个人此刻能用的命名空间（个人的，加上共享命名空间里有他的），再和令牌上的范围取交集。这个人被移出共享命名空间之后，令牌也就进不去了。
- **不带运维权限**：账号的角色来自登录会话，令牌里没有。用令牌时一律当普通用户：不能建共享命名空间，不能看集群监控。
- **存储**：新表 `UserToken`（id、账号、名称、哈希、命名空间范围、过期时间、最后使用时间和来源、创建时间）。格式 `cyp_<随机>`，按哈希查。
- **审计**：操作人记为「账号（令牌名）」。

`.cyclops/` 的 `AppToken` 先保留不动，`.cyclops/` 退役时一起删掉。

### 2. 「创建或更新并部署」接口

`POST /api/deploy/apps/apply`：

```jsonc
{
  "cluster": "stage-cluster",
  "namespace": "u-admin",                        // 可选，默认是令牌主人的个人命名空间
  "name": "pudong-uat",
  "repository": "36node-mekong/mekong-next",     // 必填，action 自动填 GITHUB_REPOSITORY
  "chartRef": "oci://harbor.36node.com/mekong-next/bus-chart",
  "chartVersion": "0.0.0-input-1a2b…",
  "values": "…YAML 原文…",                       // 仓库里的 values 文件，每次都可以传，按第 4 节合并
  "set": { "adminWeb.image.tag": "input-9f8e…" },
  "source": { "sha": "…", "ref": "refs/heads/main", "runUrl": "…" }
}
```

按「集群 + 命名空间 + 名称」查应用：

| 情况 | 行为 |
| --- | --- |
| 不存在 | 检查名称规则（第 3 节），创建应用并绑定 `repository`，然后部署 |
| 存在，绑定的就是这个代码库 | 按第 4 节更新 chart 版本和 values，然后部署 |
| 存在，绑定的是别的代码库 | **拦下**：不改任何东西，返回 409 `APP_REPOSITORY_MISMATCH`，并在 cyclops 里提醒（见下） |
| 存在，没有绑定（界面上创建的） | 同上，拦下，等用户在界面上选择「允许这个代码库部署」。这样已有的应用不会被一个碰巧同名的 CI 接管 |

**拦下之后**：

- action 这一步失败，日志写明「`u-admin/pudong-uat` 属于 `a/b`，这次来自 `c/d`，已拦下」，并给出应用页的链接。
- 应用页顶部显示一条「被拦下的部署」：来源仓库、提交、时间、发起的令牌，有两个按钮：「改绑到这个仓库」（之后这个仓库的 CI 可以部署，旧仓库会被拦下）和「忽略」。同一个仓库再来，只更新这一条，不会刷屏。
- 应用列表上这个应用带一个标记。第一版不推飞书或告警渠道。

**代码库的身份是 CI 自己报的，不是验证过的**：这一条防的是两个仓库误用同一个名称，不是防攻击，因为拿着令牌的人本来就能部署到这个命名空间。要真正验证来源，以后可以接 GitHub OIDC（action 拿 GitHub 签发的 id token，里面的仓库、分支由 GitHub 保证），到时可以去掉长期令牌。

**删除**：`DELETE /api/deploy/apps/apply?cluster=…&namespace=…&name=…&repository=…`，先卸载，再删掉应用记录。代码库不一致时同样拦下。用于 PR 关闭时清理预览。

### 3. 名称规则

- 小写字母、数字、`-`，以字母开头，最长 53 个字符（helm release 名的上限）。chart 自己有更严的要求时以 chart 为准，cyclops 不替 chart 检查（比如 bus-chart 的定时任务要求 release 名不超过 21 个字符）。
- 在一个集群的一个命名空间里，名称唯一，release 名也唯一。新应用的 release 名就是名称。
- 已有的应用（目前只有 `app_mgxmyl`，名称 `chongming-uat`，release `chongming-uat-mgxmyl`）：release 名不变。名称照旧，按名称找得到它。
- 数据库加唯一约束之前，先查一遍有没有重名；有的话先在界面上改名，再加约束。
- 界面上新建应用时，名称就是 release 名，页面上不再显示 id，也不再给名称加后缀。页面地址里仍然用内部 id。

### 4. values：CI 改什么、和界面上的编辑怎么合

- **`set` 写回应用的 values（`App.values`）**，不另设一层覆盖：界面上看到的就是集群里跑的；回滚把 values 改回那一版，镜像 tag 也跟着回去；下次在界面上部署时也会带着 CI 设的 tag。
- 按键改原文（`yaml` 的 Document API），注释、`{{ }}` 字符串、键的顺序都保留；键不存在时补上中间的层级。值一律按字符串写。
- **CI 每次都可以传整份 `values`，界面上也可以随时改，应用也可能不经过 CI 部署（2026-12-07 定）。** 两边的改动按键做三方合并：
  - 应用上多存一份 `ciValues`：上一次 CI 传来的 values 原文，作为合并的基准。
  - CI 再来时，比较「上一次 CI 传的」和「这一次 CI 传的」，只把**仓库里变了的键**改到 `App.values` 上：新增的键补上，改了值的键覆盖，仓库里删掉的键，只有在 `App.values` 里还是上一次 CI 给的值时才删（界面上改过的保留）。
  - 仓库里没变的键不碰。所以界面上改过的键，只要仓库里同一个键没变，就一直保留。
  - 同一个键两边都改了：以这次 CI 为准，并在操作记录里标出「覆盖了界面上的修改」，旧值、新值都记下来。
  - 第一次（应用是 CI 新建的，或是界面上建的、第一次被 CI 部署）没有基准：仓库文件里的键全部写进去，`App.values` 里仓库没提到的键保留。
  - 最后再套 `set`。`set` 不进基准，每次都覆盖。
  - 数组和标量一样当作一个整体值比较，不合并数组里面的元素。
  - 结果写回 `App.values`，注释和界面上写的格式保留，新加的键排在所在层级的末尾。
- 这样界面上「保存并部署」、回滚，用的都是合并后的 `App.values`，不经过 CI 也能部署。回滚把 `App.values` 改回那一版，`ciValues` 不动；下一次 CI 只会改仓库里有变化的键。
- **chart 地址**：同样按「和上一次 CI 传的比」：仓库里改了地址就跟着改，没改就保留界面上的设置。
- **界面上保存 values 加比较后写入**：编辑器带上打开时的 `valuesUpdatedAt`，期间被 CI 或别人改过就拒绝保存，提示刷新。界面上能看到哪些键是 CI 最近一次改的（操作记录里有）。

### 5. 一次部署的顺序（处理竞争和写回时机）

1. 校验令牌和命名空间权限、请求体（Zod）、名称和 chart 版本的格式（版本号放宽到 128 个字符，OCI tag 的上限）。
2. 查应用：不存在就创建并绑定代码库（命名空间里同名的并发创建，由唯一约束兜住，后到的按「已存在」处理）；代码库不一致就拦下并返回。
3. **先检查进行中的部署**，有就返回 409（`DEPLOYMENT_IN_PROGRESS`），什么都不写。action 默认等它结束再重试，最多 10 分钟。
4. 按第 4 节合并出这次的 values 原文，写 `Release`：版本号取 `r<N+1>`，用 `create` 而不是 `upsert`，撞号就重取，最多 3 次。`manifest` 里记 `valuesYaml`、`source` 和 `changes`（每个键的旧值、新值）。界面的部署和回滚也改成这样。
5. `createDeployment` 下发。抛错（集群离线、broker 不可用）时删掉这条 `Release`，values 不动。如果应用是这一步新建的，保留应用记录，方便用户去录 Secret 再重跑。
6. 下发成功后写回 `App.values` 和 `ciValues`：重新读最新的原文、重新合并，按 `valuesUpdatedAt` 比较后写入，冲突就重读重合并。
7. 返回部署记录，CLI 轮询 `GET /api/deploy/deployments/{id}` 等结果（令牌只能读自己命名空间里应用的记录）。

**没有变化时**：合并后的 values 和 chart 版本都和当前在跑的一样，直接返回「无变化」，不生成 `rN`、不跑 helm（只改文档的合并不会触发一次部署）。

### 6. 第一次部署和 Secret

- CI 第一次调用时应用被创建出来，应用页随即可用，可以录应用的 Secret。chart 需要 Secret 的话，第一次部署后 Pod 会因为缺配置起不来；用户在应用页录好，再重跑 workflow（或在界面上点部署）。
- 命名空间里的共享 Secrets 和仓库凭证不依赖应用，可以提前在「凭证与 Secrets」里准备好。PR 预览这类一个命名空间里有多个实例的，用共享 Secrets，就不需要 `.cyclops/` 那套「从 preview 复制 Secret」的机制。
- 想先录 Secret 再部署的，可以用 `create-only`：只创建、不部署。

### 7. 记录和回滚

- 操作人：「账号（令牌名）」。`source` 里的仓库、sha、run 地址只作附注。
- 应用页「操作记录」里，CI 的部署显示来源仓库和短 sha（链接到 run），展开能看到改了哪些键、旧值和新值。都存在 `Release.manifest` 里。
- 回滚不变：按一条成功的记录重新部署，并把 values 改回那一版。

### 8. chart 由应用 CI 自己推

按 ADR-0005，cyclops 不收 chart 包、不替应用推 chart：应用 CI 用 `helm push` 推到自己的 OCI 仓库，再把地址和版本交给 cyclops。目标集群拉 chart 用命名空间里的仓库凭证（或集群的默认凭证）。应该推不可变的版本号（内容指纹或带 run 编号），不要推会被覆盖的 `0.0.0-main`，否则回滚时拉到的是最新的 chart。

### 9. action 和 CLI

沿用 `36node/cyclops/.github/actions/deploy`，用有没有 `name` 区分：有 `name` 走本方案，没有就是原来的 `.cyclops/`（`app` + `profile`）。

```yaml
      - uses: 36node/cyclops/.github/actions/deploy@main
        with:
          url: ${{ secrets.CYCLOPS_URL }}
          token: ${{ secrets.CYCLOPS_TOKEN }}       # 个人令牌
          cluster: stage-cluster
          namespace: u-admin
          name: pudong-uat
          chart: oci://harbor.36node.com/mekong-next/bus-chart
          chart-version: ${{ needs.build-helm-chart.outputs.chart_fingerprint_version }}
          values-file: deploy/cyclops/pudong-uat.yaml   # 每次都传，和界面上的修改按键合并
          set: |
            adminWeb.image.tag=${{ needs.test-and-build-apps.outputs.admin_web_tag }}
            db.image.tag=${{ needs.test-and-build-apps.outputs.db_tag }}
```

| 输入 | 说明 |
| --- | --- |
| `url`、`token` | cyclops 地址、个人令牌 |
| `cluster`、`namespace`、`name` | 定位应用；`namespace` 不填是令牌主人的个人命名空间 |
| `chart`、`chart-version` | chart 的 `oci://` 地址和版本 |
| `values-file` | 仓库里的 values 文件，每次都传，和界面上的修改按键合并（第 4 节） |
| `set` | 每行一个 `key=value`，写回应用的 values |
| `action` | `deploy`（默认）、`create-only`、`delete` |
| `wait`、`wait-for-idle` | 等结果；遇到进行中的部署先等它结束 |

`repository` 和 `source` 由 action 从 GitHub 的环境变量自动填。输出：`deployment-id`、`revision`（`rN`）、`status`（`succeeded`、`failed`、`timeout`、`pending`、`unchanged`、`blocked`、`deleted`）、`app-url`。

CLI 加子命令 `cyclops apply`，和现有 `deploy` 共用轮询、打印日志、写结果文件的代码，action 仍然通过 CLI 镜像调用。

### 10. 一个仓库部署多个应用

mekong-next 这样的仓库一次合并要部署好几个应用（浦东 UAT、崇明 UAT，以后还有生产、PR 预览，可能还有同命名空间里的 stargate），action 会被调用多次。按这个设计：

- **一个令牌管全部**：令牌按命名空间生效，不按应用签，仓库只存一个 `CYCLOPS_TOKEN`。应用分在几个命名空间时，令牌的范围把这几个都列上。
- **绑定按应用记，一个仓库可以绑很多应用**：拦下只发生在「同一个名称被另一个仓库占着」时。同一个仓库的多次调用，各自找到各自的应用，互不影响。
- **每个应用调一次 action**，用 matrix 并行：每次调用有自己的部署记录、日志和结果，哪个失败一眼能看出来，重跑也只重跑失败的那个。进行中的检查按应用算，不同应用可以同时部署。
- **有先后的放在不同的 step 或 job 里**：比如 stargate 要先于 mekong-next 部署，就先调一次 stargate、等到成功（`wait` 默认就会等），再调 mekong-next。cyclops 不管应用之间的依赖。
- **各应用自己的配置放在仓库里各自的文件**（如 `deploy/cyclops/pudong-uat.yaml`、`chongming-uat.yaml`），共用的镜像 tag 在 workflow 里算一次，`set` 给每个应用各传一遍。
- **不做「一次调用部署多个应用」**：那样要把多个应用的成败合成一个结果，部分成功时不好处理，也不好重跑。需要的话以后在 action 里读一个列表、逐个调用，接口不变。

```yaml
  deploy:
    strategy:
      fail-fast: false
      matrix:
        include:
          - { name: pudong-uat, namespace: mekong-uat }
          - { name: chongming-uat, namespace: mekong-uat }
    steps:
      - uses: 36node/cyclops/.github/actions/deploy@main
        with:
          url: ${{ secrets.CYCLOPS_URL }}
          token: ${{ secrets.CYCLOPS_TOKEN }}
          cluster: stage-cluster
          namespace: ${{ matrix.namespace }}
          name: ${{ matrix.name }}
          chart: oci://harbor.36node.com/mekong-next/bus-chart
          chart-version: ${{ needs.build-helm-chart.outputs.chart_fingerprint_version }}
          values-file: deploy/cyclops/${{ matrix.name }}.yaml
          set: |
            adminWeb.image.tag=${{ needs.test-and-build-apps.outputs.admin_web_tag }}
```

### 11. `.cyclops/` 的定位

本方案覆盖 `.cyclops/` 的用途：仓库决定部署什么（`values-file`），CI 触发部署，PR 预览就是用 `<名称>-pr-<编号>` 创建应用、PR 关闭时 `delete`。所以：

- `.cyclops/` 从现在起只维护、不加功能，文档里不再推荐。
- 现有用户（`chongming-next`、cyclops 自己的 UAT、样例应用）迁到新方式之后，另写一份 ADR 退役 `.cyclops/`、`AppToken`、`profile`、变量覆盖这一套。

## mekong-next 怎么接（在 mekong-next 仓库做，这里只列要点）

1. **命名空间**：平台运维在 stage 集群建共享命名空间 `mekong-uat`，把 `admin` 账号加进去。浦东 UAT 和崇明 UAT 都放在这里。
2. **令牌**：`admin` 签一个个人令牌，范围限定为 `mekong-uat`，存成仓库 secret `CYCLOPS_TOKEN`。
3. **认证服务**：stargate 先复用 stage 上已有的，在两个应用的 values 文件里填它的地址；两个密钥按崇明 UAT 那次的做法，从那边的 Secret 用管道传进 `mekong-uat`（共享 Secrets 或应用 Secret），不显示。浦东 UAT 用哪一个 stargate，上线时对一下 stage 上现有的再定。
4. **两个应用都由 CI 第一次部署时创建**：名称 `pudong-uat`、`chongming-uat`，release 名就是名称，都在 21 个字符以内（bus-chart 的定时任务有这个限制）。第一次先用 `create-only` 建出来，录好 Secret，再正常部署。
5. **旧的崇明 UAT**（`app_mgxmyl`，在 `u-admin`）：新的 `chongming-uat` 在 `mekong-uat` 里跑起来、验证过之后，在界面上卸载并删除。换命名空间等于重新安装，旧应用自带的 postgres 数据不会跟过去；UAT 的数据要不要搬，下线前再确认。两边的域名不同（旧的是 `app-xxxxxx.example.com`），可以同时存在一段时间。
6. **chart**：两个应用都用 CI 推的 `oci://harbor.36node.com/mekong-next/bus-chart`。`build-helm-chart` 在 main 上输出的是会被覆盖的 `0.0.0-main`，指纹版本只在 PR 上输出，要加一个输出（如 `chart_fingerprint_version`）给部署用。
7. **values 文件**：仓库里每个应用一份，如 `deploy/cyclops/pudong-uat.yaml`、`deploy/cyclops/chongming-uat.yaml`（可以从 `.cyclops/envs/chongming.yaml` 改过来）。
8. **镜像 tag**：`set` 填 CI 构建的 6 个镜像（`adminWeb`、`xingxingRobot`、`cpoSandbox`、`db`、`tboxConsumer`、`busJob` 的 `.image.tag`）。崇明开了 `busTbox` 和 `backupLog`，但 CI 不构建这两个镜像，它们的 tag 停在 values 里写的值（chart 默认是会变的 `main`）。要么在 values 文件里固定一个 tag，要么扩充 CI 的构建。
9. 旧 cyclops 的 `mekong-next-uat` 和 PR 预览，等新链路稳定后改成本方案的 PR 预览做法。

## 实施步骤（拍板后）

1. db：`UserToken` 表；`App` 加 `repository`、`ciValues`、`ciChartRef`（合并的基准）、被拦下的部署（单独一张小表，或 `App` 上一个 JSON 字段）；`App` 加「集群 + 命名空间 + 名称」唯一约束。加约束前先检查生产库有没有重名。
2. services：令牌的签发、校验和按命名空间实时取权限；`applyApp`（第 2、5 节）；values 的按键三方合并（第 4 节）；平台运维在「应用管理」里能看到所有命名空间的应用（现在只能打开、列表里看不到）；名称规则和 release 名改为名称本身；`Release` 改成 `create` 并处理撞号；chart 版本放宽到 128；`createRelease` 和通用部署接口拒绝界面应用的 key；界面保存 values 加比较后写入；拦下和改绑。单元测试：三方合并（仓库新增、改值、删键，界面改过的键保留，两边都改时以 CI 为准并记下来，注释保留）、撞号、写回冲突、代码库不一致、令牌范围和过期。
3. admin：用户设置的「访问令牌」；`POST`、`DELETE /api/deploy/apps/apply`；应用页的「被拦下的部署」和「允许这个代码库」；新建页去掉 id 展示和名称后缀；`versions-panel.tsx` 的版本号放宽；操作记录显示来源。
4. CLI：`cyclops apply`。action：按有没有 `name` 分支，新输入和互斥检查。
5. e2e：`tools/e2e` 加一个阶段，用个人令牌走一遍：首次创建 → 改 tag 部署 → 另一个仓库同名被拦下 → 改绑 → 回滚 → 删除。
6. 文档：新 ADR（部分取代 ADR-0004 第 1、2 条：应用可以由 CI 按名称创建，名称在命名空间内唯一，release 名就是名称，部署凭证是个人令牌）；更新[应用管理规格](../specs/current/apps/index.md)、[应用部署](../architecture/deploy/overview.md)、[给应用接入 cyclops](../runbooks/onboard-app.md)。
7. 发版：db、admin、CLI 镜像（`feat`）。控制端先升级（含加唯一约束），CLI 镜像后发。agent 不用动。

## 拍板结果（2026-12-07）

1. **values**：CI 每次都可以改，界面也可以改，应用也可能不经过 CI 部署。按键三方合并，见第 4 节。
2. **界面上创建、没绑定代码库的应用**被 CI 同名部署时：拦下，等用户在界面上点「允许这个代码库部署」。
3. **提醒**：第一版是 action 失败，加上应用页和应用列表上的标记，不推飞书或 Alertmanager。
4. **令牌**：默认 90 天过期，可以选不过期；所有账号都能签。
5. **没变化时跳过**：合并后的 values 和 chart 版本都和当前在跑的一样，就返回「无变化」，不部署。
6. **chart 版本号**：cyclops 放宽到 128 个字符，直接用 `0.0.0-input-<sha256>`。
7. **mekong-next**：两个应用都放 `mekong-uat`；`admin` 账号能看到所有命名空间（平台运维在「应用管理」里看全部，并且加进 `mekong-uat`，令牌才能部署到那里，因为令牌不带运维权限）；stargate 先复用已有的。

## 实施记录（2026-12-07）

- 已实现：个人令牌（「访问令牌」页、`UserToken` 表）、`POST/DELETE /api/deploy/apps/apply`、按键三方合并（`services/deploy/values-merge.ts`，带单测）、代码库绑定和拦下提示（应用列表、应用页横幅、设置里解除绑定）、`cyclops apply`、action 的 `name` 用法、版本记录带来源和改动、chart 版本放宽到 128。
- 和计划的出入：新建应用时以仓库传来的 values 原文为起点（保留注释），只套 `set`；部署记录的改动列表只有 `set` 的键。
- 本地用真实 Postgres 跑过一遍 services 层的流程（创建并部署、同内容跳过、界面修改保留、覆盖标记、代码库不符拦下与放行、create-only、令牌范围、删除）；MQTT 是假的，没有经过 agent。
- 升级控制端前要确认库里没有同一命名空间下重名的应用，否则 `db push` 加唯一约束会失败。
