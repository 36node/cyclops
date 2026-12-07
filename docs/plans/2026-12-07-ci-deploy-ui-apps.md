# 应用仓库的 CI 部署界面上创建的应用

> 状态：方案，待拍板（2026-12-07）。拍板之前不改代码。
> 依据：[ADR-0004](../adr/0004-app-is-a-chart-in-a-namespace.md)（应用在界面上创建）、[ADR-0003](../adr/0003-k8s-only-action-trigger-secrets.md) 第 3 条（部署由 GitHub Action 触发）、[ADR-0005](../adr/0005-no-built-in-registry.md)（cyclops 不碰仓库）。
> 起因：mekong-next 要让浦东 UAT、崇明 UAT 在每次 main 合并后自动更新各组件的镜像 tag 并部署，不再在界面上手工点，同时把旧 cyclops 的 webhook + playbook 链路换掉。

## 目标

1. 应用仓库的 GitHub Actions 能部署一个**界面上创建的应用**（id 形如 `app_xxxxxx`）：更新 chart 版本和 values 里的几个键（镜像 tag），部署，等到结果。
2. 鉴权的范围是一个应用。这个应用已经固定在一个集群的一个命名空间里，所以 token 动不了别的东西。
3. CI 改动的内容进入应用的 values 和部署记录：界面上看得到、回滚得回去、下次在界面上部署不会丢。
4. 现有的 `.cyclops/` 链路不受影响。

不在范围内：PR 预览（每个 PR 一个实例）、CI 录入 Secret、CI 改 chart 地址、CI 卸载应用。

## 现状和缺口

### 两条链路

| | `.cyclops/` 应用（ADR-0002） | 界面上创建的应用（ADR-0004） |
| --- | --- | --- |
| 应用 id | 仓库里 `cyclops.yaml` 的 `id`，如 `mekong-next` | `App.id` = `app_xxxxxx`；内部标识 `App.key` = `app-xxxxxx` |
| 配置在哪 | 仓库：`values.yaml` + `envs/<profile>.yaml`，发布时打进 `Release` | `App.values`（YAML 原文），界面上编辑 |
| 一次部署 | CLI 发布 `Release`（版本号由 CI 定）→ `createDeployment` | `deployApp` 把当时的 chart 版本和 values 写成 `Release`（`appId` = key，版本号 `r1`、`r2`……，profile `default`）→ `createDeployment` |
| chart | CLI 打包、推到 registry | 用户填 `oci://` 地址，CI 自己推 |
| CI 入口 | action → CLI → `POST /api/deploy/releases`、`POST /api/deploy/deployments` | **没有** |
| token | `AppToken`，按应用 id，带允许的集群列表；只有全局 token / 平台运维能签（集群页「接入」） | **没有** |

### 缺口

1. **没有签发入口。** 签 token 的接口和界面都只接受 `.cyclops/` 的应用 id 和集群列表。技术上可以给 `app-xxxxxx` 签一个，但下面第 3 条会出问题。
2. **没有部署接口。** 界面应用的部署只有 server action（`deployApp`、`rollbackApp`），要登录账号（`Viewer`）。现有的 `POST /api/deploy/releases` 收的是 `.cyclops/` 的清单，`POST /api/deploy/deployments` 只能部署已经存在的 `Release`，两者都不会改 `App.values`，也做不到「改一个镜像 tag」。
3. **给 `app-xxxxxx` 签的 token 在旧接口上越权**（读代码得出，没有实测）。 `assertScope` 只比 `appId`，所以这个 token 能调 `POST /api/deploy/releases` 覆盖 `r1`、`draft` 这些记录：可以改掉 `chartRef`，也可以改掉 `default` profile 里的 release 和 namespace。`buildDeployTarget` 的目标取自 `Release`，不取自 `App`，归属检查只拦「别的应用部署过的目标」，这就成了绕出命名空间边界的口子。新入口必须同时把这条路堵上。
4. **版本号生成有竞争。** `deployApp` 先 `count + 1` 算出 `rN`，再 `upsert` 写 `Release`，然后才在 `createDeployment` 里检查有没有进行中的部署。界面上很少同时点两次，CI 遇到两次接连的合并就会撞上：后一次会改写前一次正在部署的那条 `Release`。
5. **chart 版本号长度。** `services/deploy/app.ts` 的 `CHART_VERSION_PATTERN` 和应用页的 `versions-panel.tsx` 都限制最多 63 个字符。mekong-next 推的不可变 chart 版本是 `0.0.0-input-<sha256>`，共 76 个字符，过不了检查。另一个版本 `0.0.0-main` 每次合并都会被覆盖，写进部署记录也回滚不回去。agent 协议只要求非空，agent 只把版本号传给 `helm --version`，不写进标签；bus-chart 的 `helm.sh/chart` 标签会截到 63 个字符。所以放宽只涉及控制端的这两处。
6. **chart 地址对不上。** `app_mgxmyl` 的 chart 是 `oci://harbor.36node.com/mekong-next/charts/bus-chart`（试点时手工推的），mekong-next 的 CI 和 `release.yml` 都推到 `oci://harbor.36node.com/mekong-next/bus-chart`。CI 只给版本号，地址又不改，就会拉不到 chart。

## 方案

### 1. 鉴权：每个应用一个 token，范围就是这个应用

- **签发**：应用页的「设置」里加「CI 部署 token」，能用这个应用所在命名空间的账号都能签（他们本来就能部署这个应用）。token 只显示一次，重新签发会换掉旧的，可以吊销；删除应用时一起删除。审计记录签发人。
- **范围**：一个应用。集群和命名空间由应用决定，签发时不用选集群。
- **存储**：沿用 `AppToken` 表，`appId` 存 `App.key`，`clusters` 存应用所在的集群（和旧检查兼容）。token 格式不变：`cyt_app-xxxxxx_<随机>`。不改 schema。
- **识别**：`resolveDeployScope` 查到 `appId` 是某个 `App` 的 key 时，返回新的范围 `{ kind: "ui-app", appId: "app_xxxxxx", key: "app-xxxxxx", environmentId }`，和 `.cyclops/` 的 `{ kind: "app" }` 分开。之后每个接口按范围的种类决定放不放行，不再靠 `appId` 字符串碰巧相等。
- **集群页「接入」里的旧签发入口**：拒绝 `app-xxxxxx` 这类 id，提示到应用页签发。

这个 token 能做什么（缺口 3 的处理）：

| 接口 | `ui-app` token | 说明 |
| --- | --- | --- |
| `POST /api/deploy/apps/{id}/deploy`（新） | 只能是自己的应用 | 见第 2 节 |
| `GET /api/deploy/apps/{id}`（新） | 只能是自己的应用 | 当前 chart 版本、状态、最近操作，给 CI 判断用 |
| `GET /api/deploy/deployments/{id}` | 只能是自己应用的记录 | CLI 等结果时轮询用 |
| `POST /api/deploy/releases` | 拒绝 | 而且**不论用什么 token**，`createRelease` 都拒绝 `appId` 属于某个 `App` 的清单 |
| `POST /api/deploy/deployments` | 拒绝 | 而且不论用什么 token，`appId` 属于 `App` 的都拒绝：界面应用只能走新接口或界面 |
| `targets/secrets`、`targets/variables`、`targets/actions`、`targets/logs` | 拒绝 | 第一版只开放部署。Secret 仍然只在界面上录 |
| `GET /api/deploy/environments`、`releases`、`deployments`、`targets` 列表 | 拒绝 | CI 用不到 |

以后可以换成 GitHub OIDC（action 拿 GitHub 签的 id token，cyclops 校验仓库和分支），就不需要长期 token 了。第一版不做，但接口的鉴权集中在 `resolveDeployScope`，到时加一种范围即可。

### 2. CI 能改什么：chart 版本，加上 values 里指定的键

新接口 `POST /api/deploy/apps/{id}/deploy`，`{id}` 是 `app_xxxxxx`：

```jsonc
{
  "chartVersion": "0.0.0-input-1a2b…",          // 可选，不填用当前在跑的版本
  "set": {                                       // 可选，最多 50 个键
    "adminWeb.image.tag": "input-9f8e…",
    "busJob.image.tag": "input-7c6d…"
  },
  "source": {                                    // 可选，action 自动填，只用于展示和审计
    "repository": "36node-mekong/mekong-next",
    "sha": "…", "ref": "refs/heads/main",
    "runUrl": "https://github.com/…/actions/runs/…"
  }
}
```

**`set` 写回应用的 values（`App.values`），不另设一层覆盖。** 理由：

- ADR-0004 第 3 条说配置就是 values 原文。另加一层「CI 覆盖」，界面上看到的 values 就和集群里跑的对不上。
- 写回之后，界面上「保存并部署」会带着 CI 设的 tag，不会把镜像退回旧版本。
- 回滚（ADR-0004 第 4 条）把 values 改回那一版，旧的镜像 tag 也跟着回去，回滚就是完整的。下一次 CI 部署会重新设上新 tag。

细节：

- **按键改原文，不重写整份 YAML。** 用 `yaml` 的 Document API（`doc.setIn`）改，注释、`{{ }}` 字符串、键的顺序都保留。键不存在时补上中间的层级。路径用 `.` 分隔，第一版不支持数组下标和带 `.` 的键。
- **值一律按字符串写**（相当于 helm 的 `--set-string`）。镜像 tag 像 `2.4` 时，也不会被当成数字。以后需要别的类型再加 `setJson`。
- **不限制能改哪些键。** token 持有者本来就能指定 chart 版本，chart 的内容由应用仓库决定，所以白名单不构成安全边界，只防误操作。审计和操作记录里会写清楚改了哪些键（见下）。是否要白名单列为决策点。
- **chart 地址 CI 不能改**，只能在界面上改（缺口 6 的处理见「mekong-next 怎么接」）。
- **chart 版本号放宽到 128 个字符**（OCI tag 的上限），界面和接口共用这条规则，解决缺口 5。`Release.version` 仍然是 `rN`，不受影响。

### 3. 一次 CI 部署的顺序（解决竞争和写回时机）

1. 校验 token 范围、请求体（Zod）、chart 版本格式。
2. **先检查进行中的部署**，有就返回 409（`DEPLOYMENT_IN_PROGRESS`），什么都不写。
3. 读出 `App.values`，套上 `set`，得到这次的 values 原文。
4. 写 `Release`：版本号取 `r<N+1>`，**用 `create`，不再用 `upsert`**。撞上唯一约束说明有并发，重取 N 再试，最多 3 次。`manifest` 里除了 `valuesYaml`，再记 `source` 和 `changes`（每个键的旧值、新值）。界面的 `deployApp`、`rollbackApp` 一起改成这样。
5. `createDeployment` 下发。抛错时（集群离线、broker 不可用、并发）删掉第 4 步的 `Release`，`App.values` 不动，CI 这一步失败。
6. 下发成功后写回 `App.values`：重新读最新的原文，再套一次 `set`，按 `valuesUpdatedAt` 做比较后写入（compare-and-swap），冲突就重读重套。`set` 只改明确的几个键，所以在别人刚保存的版本上重套也是对的。`valuesUpdatedBy` 记为 token 的身份 `ci:<应用 id>`。
7. 返回部署记录，CLI 轮询 `GET /api/deploy/deployments/{id}` 等结果（和现在一样，最多 20 分钟）。

helm 执行失败时，`App.values` 里已经是新 tag。这和界面上「保存并部署」失败的效果一样，下次部署（界面或 CI）会再试这组 tag。

**界面上保存 values 也加 compare-and-swap**：编辑器带上打开时的 `valuesUpdatedAt`，期间被 CI 或别人改过就拒绝保存，并提示「配置已被修改，请刷新后再改」。不加的话，一个开了很久的标签页保存时会把 CI 设的 tag 悄悄改回去。

**遇到 409 时**：action 默认等进行中的部署结束再重试，最多等 10 分钟（新输入 `wait-for-idle`，默认 `true`）。main 上接连合并两次时，第二次会排在第一次后面，不会直接失败。

### 4. 操作记录和回滚

- 操作人一律用 token 的身份 `ci:<应用 id>`。`source`（仓库、sha、run 地址）是 CI 自己填的，cyclops 不校验，只作附注，不能当审计身份。
- 应用页「操作记录」里，CI 发起的部署显示「CI」，附注「仓库@短 sha」（链接到 run），展开能看到改了哪些键、从什么改成什么。数据都在 `Release.manifest` 里，不改 schema。
- 回滚不变：选一条成功的部署，用那条记录的 chart 版本和 values 再部署，并把 `App.values` 改回去。这条回滚记录的来源记为操作人。
- 审计：`app-deploy`，操作人 `ci:<应用 id>`，附 `source`。

### 5. chart 由应用 CI 自己推

按 ADR-0005，cyclops 不收 chart 包，也不替应用推 chart：应用 CI 用 `helm push` 推到自己的 OCI 仓库，再把版本号交给 cyclops。目标集群拉 chart 用的是命名空间里的仓库凭证（或集群的默认凭证）。action 对界面应用不做打包和推送，`registry*` 这些输入不适用。

建议 CI 推**不可变**的版本号（内容指纹或带 run 编号），不要推会被覆盖的 `0.0.0-main`。用后者的话，回滚到某条记录时拉到的是最新的 chart，记录就失去意义了。

### 6. action 和 CLI

**沿用同一个 action**（`36node/cyclops/.github/actions/deploy`），用 `app` 的格式区分：`app_` 加 6 位就是界面应用，否则走原来的 `.cyclops/` 逻辑。

```yaml
      - uses: 36node/cyclops/.github/actions/deploy@main
        with:
          url: ${{ secrets.CYCLOPS_URL }}
          token: ${{ secrets.CYCLOPS_PUDONG_UAT_TOKEN }}
          app: app_ab12cd
          # 要求 main 上也输出不可变的指纹版本，见「mekong-next 怎么接」第 3 条
          chart-version: ${{ needs.build-helm-chart.outputs.chart_fingerprint_version }}
          set: |
            adminWeb.image.tag=${{ needs.test-and-build-apps.outputs.admin_web_tag }}
            db.image.tag=${{ needs.test-and-build-apps.outputs.db_tag }}
            busJob.image.tag=${{ needs.test-and-build-apps.outputs.bus_job_tag }}
```

| 输入 | 界面应用 | `.cyclops/` 应用 |
| --- | --- | --- |
| `url`、`token`、`app` | 必填 | 必填 |
| `chart-version`（新） | 可选，不填用当前版本 | 不适用，填了报错 |
| `set` | 写回应用的 values | 和原来一样（发布时覆盖基础 values） |
| `wait` | 同原来 | 同原来 |
| `wait-for-idle`（新） | 默认 `true`，见第 3 节 | 也可以用 |
| `cluster`、`profile` | 不填；填了报错（应用已经固定在一个集群里） | 必填（`action.yml` 里改成非必填，由 `run.sh` 检查） |
| `version`、`publish`、`alias`、`dir`、`registry*`、`action: uninstall`、`if-deployed` | 填了报错 | 同原来 |

输出：`deployment-id`、`version`（界面应用是 `rN`）、`status`，界面应用另有 `chart-version`。

action 自动把 `GITHUB_REPOSITORY`、`GITHUB_SHA`、`GITHUB_REF` 和 run 的地址作为 `source` 传进去。

CLI 加子命令 `cyclops app deploy --app app_xxxxxx [--chart-version v] [--set k=v ...] [--no-wait] [--wait-for-idle] [--result-file]`，和现有 `deploy` 共用轮询、打印日志、结果文件的代码。action 仍然通过 CLI 镜像调用，只维护一个客户端。

不另做一个 action 的原因：应用仓库只需要知道一个 `uses`；迁移时把 `app` 从 `mekong-next` 换成 `app_xxxxxx`、删掉 `profile` 这几行就行。代价是 `run.sh` 里多一个分支，要在两边都检查输入是否混用。

### 7. `.cyclops/` 这条路以后的定位

- **保留，只维护、不加新功能**。它仍然是 PR 预览（`alias` 按 PR 复制 profile）的唯一做法，也适合想把部署配置放在仓库里审查的应用（如现在的 `chongming-next`）。
- 新应用一律在界面上创建，用本方案接 CI。文档里 `.cyclops/` 的入口（[给应用接入 cyclops](../runbooks/onboard-app.md)）改成「界面应用 + CI」在前、`.cyclops/` 在后并注明适用场景。
- 什么时候退役：界面应用能做「按 PR 克隆一个实例、PR 关闭时删掉」之后，再写一份决策记录讨论退役。这份方案不做这件事。

## mekong-next 怎么接（在 mekong-next 仓库做，这里只列要点）

1. **浦东 UAT**：在界面上创建应用。名称不超过 14 个字符（release 名 `<名称>-<6 位>` 要在 21 个字符以内，bus-chart 的定时任务有这个限制），如 `pudong-uat`。命名空间用 `u-admin` 还是建一个共享命名空间（如 `mekong-uat`）由你定。旧链路部署 UAT 之前会先部署配套的 stargate（`stargate-next-mekong-uat`），新应用的认证服务从哪来要先定，见决策点。
2. **崇明 UAT**（`app_mgxmyl`）：在界面上把 chart 地址改成 CI 推的 `oci://harbor.36node.com/mekong-next/bus-chart`，或者让 CI 再往 `…/charts/bus-chart` 推一份。见决策点。
3. **chart 版本**：main 上已经同时推了 `0.0.0-input-<sha256>` 和 `0.0.0-main`，但 `build-helm-chart` 这个 job 在 main 上**输出**的是 `0.0.0-main`（指纹版本只在 PR 上输出）。要加一个输出（如 `chart_fingerprint_version`）给部署用。cyclops 放宽到 128 个字符以后，直接用指纹版本。
4. **workflow**：`deploy` job 里对两个应用各调一次 action（matrix：应用 id × token 的 secret 名），`set` 填 CI 构建的 6 个镜像的 tag（`adminWeb`、`xingxingRobot`、`cpoSandbox`、`db`、`tboxConsumer`、`busJob` 的 `.image.tag`，键名按 bus-chart 的 values）。两个 token 存成 `CYCLOPS_PUDONG_UAT_TOKEN`、`CYCLOPS_CHONGMING_UAT_TOKEN`。
   - 崇明开了 `busTbox` 和 `backupLog`，但 mekong-next 的 CI 不构建这两个镜像（`deploy-image-outputs.mjs` 只输出上面 6 个）。它们的 tag 不会被 CI 更新，停留在 values 里写的值（chart 默认是会变的 `main`）。要么在应用的 values 里固定一个 tag，要么扩充 CI 的构建和输出。
5. 旧 cyclops 的 `mekong-next-uat` 和 PR 预览暂时不动。等新链路稳定后单独决定：要么 PR 预览改用 `.cyclops/` + `alias`，要么等界面应用支持克隆。

## 实施步骤（拍板后）

1. services：`ui-app` 范围、签发和吊销、`deployAppFromCi`（第 3 节的顺序）、`Release` 改成 `create` 并处理并发、chart 版本放宽到 128、`createRelease` 和通用部署接口拒绝界面应用的 key、界面保存 values 的 compare-and-swap。补单元测试：`set` 改原文（注释、模板字符串、补层级）、并发撞号、写回冲突、各接口的放行表。
2. admin：应用页 `versions-panel.tsx` 的版本号放宽到 128；`POST /api/deploy/apps/[appId]/deploy`、`GET /api/deploy/apps/[appId]`（`[appId]` 既可能是 `.cyclops/` 的 id，也可能是 `app_xxxxxx`，按格式分开处理）；应用页「设置」的 token 卡片；操作记录显示 CI 来源和改动；集群页旧签发入口拒绝界面应用。
3. CLI：`cyclops app deploy`。action：`run.sh` 按 `app` 分支，新输入和互斥检查。
4. e2e：`tools/e2e` 加一个阶段，用界面应用走一遍 action（签 token → CI 改 tag 部署 → 界面保存冲突 → 回滚）。
5. 文档：新 ADR（ADR-0004 把 action 降为非入口，本方案让它重新成为界面应用的 CI 入口）；更新[应用管理规格](../specs/current/apps/index.md)、[应用部署](../architecture/deploy/overview.md)「界面上创建的应用」一节、[给应用接入 cyclops](../runbooks/onboard-app.md)。
6. 发版：admin、CLI 镜像各发一版（`feat`）。控制端先升级，CLI 镜像后发，否则新 CLI 会调到不存在的接口。agent 不用动。
7. 线上：升级生产控制端，给 `app_mgxmyl` 签 token，在 mekong-next 上接（单独的 PR）。

## 要你拍板的点

1. **token 的范围**：一个应用一个 token（推荐，最小权限；mekong-next 要存两个 secret），还是一个命名空间一个 token（能部署这个命名空间里全部应用，CI 只存一个 secret）？
2. **谁能签 token**：能用这个命名空间的账号都能签（推荐），还是只有平台运维？
3. **`set` 的语义**：写回 `App.values`（推荐，界面和集群一致，回滚完整），还是只作为这一次部署的覆盖、不改应用的 values？
4. **要不要键的白名单**：不限制（推荐，第一版）；还是在应用设置里配 CI 能改的键（如 `*.image.tag`）？
5. **chart 版本号**：cyclops 放宽到 128 个字符，直接用 `0.0.0-input-<sha256>`（推荐）；还是 mekong-next 另推一个短的不可变版本？
6. **崇明 UAT 的 chart 地址**：在界面上改成 `oci://harbor.36node.com/mekong-next/bus-chart`（推荐，和 CI、`release.yml` 一致）；还是让 mekong-next 的 CI 再往 `…/charts/` 推一份？
7. **action**：沿用一个 action、按 `app` 的格式区分（推荐）；还是新做一个 `deploy-app` action？
8. **409 的处理**：action 默认等进行中的部署结束再重试（推荐）；还是直接失败？
9. **`.cyclops/` 的定位**：保留、只维护，PR 预览继续用它（推荐）；还是现在就计划退役？
10. **CI token 第一版只开放部署**：不能看日志、重启、录 Secret，`set` 只写字符串（推荐）；还是第一版就开放日志读取？
11. **没有变化时是否跳过**：tag 和 chart 版本都和当前一样时，直接返回「无变化」、不生成 `rN`、不跑 helm（推荐，比如只改了文档的合并）；还是照常再部署一次？
12. **浦东 UAT 的认证服务和命名空间**：复用 stage 上已有的 stargate（像崇明 UAT 复用 `chongming-next` 的那样），还是新部署一份？命名空间用 `u-admin` 还是新建共享命名空间？这一条属于 mekong-next 的接入，可以晚点定，但会影响第一次部署。
