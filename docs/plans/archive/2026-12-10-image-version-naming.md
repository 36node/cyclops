# 镜像和 chart 统一版本号，清理内部镜像仓库

> 状态：已完成（2026-12-10），实施记录见文末。
> 参考：youyuan-next 12-09 做过同样的统一（版本号格式、CI 命名、保留规则都沿用它的做法）；控制端按版本分组比较新旧已在 [#37](https://github.com/36node/cyclops/pull/37) 合并。
> 前提：[#43](https://github.com/36node/cyclops/pull/43)（控制端和 agent 合成一个 chart，[ADR-0012](../../adr/0012-one-chart-with-switches.md)）已合并，0.5.0 已发布。合并后三个镜像只跟一个 chart，一个版本号就能管全部。

## 要解决的问题

- CI 推到内部 Harbor 的镜像用 `input-<64 位指纹>` 标识，chart 是 `0.0.0-uat.<运行号>` / `0.0.0-pr-N.<运行号>`，三套命名互不对应，从版本号看不出是哪个提交。
- UAT 打 chart 时没带 `--app-version`，appVersion 一直是仓库里的正式版本号，chart 指不到 CI 的镜像，只能每次用 `set web.image.tag=input-…` 单独指定。这个值存进了控制端里 `cyclops-uat` 应用的 values，所以在控制端回滚 chart 版本时镜像不会跟着回滚。
- UAT agent 的镜像在 `infra/uat/agent-values.json` 里写死成一个 `input-…`，看不出版本，也不随 CI 更新。
- 内部 Harbor 的 cyclops 项目没有保留策略：旧部署系统（runner、aio、cluster、db、mqtt-* 等）的镜像仓库还在；admin 仓库里 170 多个制品，大部分是 `input-*` 和 `pr-*`。

## 版本号格式

同一次 CI 构建，chart 和 admin、agent、gateway 三个镜像用同一个版本号。

| 类型 | 写法 | 来源 | 放在哪 |
| --- | --- | --- | --- |
| 正式 | `0.5.0` | 发版（`release.yml`） | Docker Hub `36node/cyclops-*`，不变 |
| 构建 | `0.5.0-sha-0123456` | main 和 PR 的每次 CI | 内部 Harbor |

- 前缀取该提交 `infra/helm/cyclops/Chart.yaml` 的 `version`（Release Please 维护，等于已发布的版本），后缀是提交的 7 位短 SHA。PR 取 head 提交，不取 GitHub 的临时合并提交。
- 写成 `-sha-`，不写 `-sha.` 或 `-<SHA>`：短 SHA 全是数字且以 0 开头时 Helm 会拒绝后两种。
- 控制端的 `versionGroup`（`packages/agent-protocol/namespace.ts`）把 `-sha-` 认作“构建”，不参与新旧比较。
- **不做 `rc`。** youyuan 给 Release PR 的构建打 `x.y.z-rc.N`，是为了发版时原样提升。cyclops 发版不提升（见下），`rc` 没有用处。
- 镜像另留一个会被覆盖的 `main` 标签，指向 main 的最新构建，部署不依赖它。

## 改动一：CI（`ci.yml`）

一个 PR，提交类型 `ci:`，不触发发版。

**版本号**

- docker 作业开头算一次 `VERSION={Chart.yaml version}-sha-{短 SHA}`，作为作业输出；deploy 作业用它。

**镜像**

- 去掉 `docker/metadata-action` 的三段和指纹逻辑（`tools/ci/docker-image-fingerprint.sh`、“Retag image cache hits” 整步、TTL 重建）。
- 每个目标：Harbor 上已有 `<目标>:$VERSION` 就跳过（同一提交重跑）；否则 bake 并推 `$VERSION`，非 PR 的构建再推 `main`。
- 不再产生 `input-*`、`pr-N`。最近 7 次 CI 里没命中指纹时的 bake 耗时是 29–39 秒，去掉指纹每次多花的时间可以接受。
- 构建时就打版本号标签，不学 youyuan 的“先按摘要推、检查通过再打标签”：cyclops 的部署本来就要等 test 作业成功，发版也不从这里取镜像，没必要多这一步。

**chart 和部署**

- UAT：`helm package --version "$VERSION" --app-version "$VERSION"` 推到 Harbor 的 `charts/cyclops-chart`；部署传 `chart-version: $VERSION`，去掉 `set: web.image.tag=…`。
- PR 预览：Action 的 `version:` 改成 `$VERSION`（CLI 的 `release` 本来就把它同时用作 chart 的 appVersion），去掉 `set` 里的 `web.image.tag`。
- 同一提交重跑会得到同一个版本：控制端发布版本时按“应用 + 版本”更新已有记录，Harbor 同版本推送会覆盖，都不会报错。

**清掉存量值**

- `infra/uat/values.yaml` 的 `web.image` 下加 `tag: ""`。控制端对 CI 传来的 values 做三方合并：这个键在仓库里从无到有，会覆盖应用里存着的 `input-…`，之后 tag 跟着 chart 版本走。不加这一行，去掉 `set` 后 UAT 会一直停在最后一个 `input-*` 镜像上。
- `infra/uat/agent-values.json` 去掉写死的 `image.tag`，改成随 chart 版本（见改动三）。

**文档**

- `docs/runbooks/ci.md`（指纹、retag、TTL 几节）、`docs/runbooks/uat.md`、`.agents/skills/release/SKILL.md`、根目录 `AGENTS.md` 的 Map（`tools/ci` 后的“镜像指纹”）、`.cyclops/values.yaml` 的注释。改完 `AGENTS.md` 跑 `just setup` 重新生成 `CLAUDE.md`。

## 改动二：发版（`release.yml`）

**继续从发版 tag 重新构建，推 Docker Hub，不改成提升。**

- 提升要把 Harbor 上验证过的镜像跨仓库复制到 Docker Hub：发版作业要能访问内部 Harbor、拿到它的凭证，而且 `release.yml` 和 `ci.yml` 由同一次 push 触发，得先等 CI 把那个版本构建完。代价大，收益是“发布的镜像就是验证过的那份”，先不做。
- 顺手删掉给 gateway 单独写 tag 的那行（`yq -i '.gateway.image.tag = …'`）：现在所有镜像同版本，默认就跟 appVersion。

## 改动三：UAT 切到新版本号

改动一合并后，main 的第一次 CI 会把 UAT 控制端部署成 `x.y.z-sha-<SHA>`。确认：

- 控制端的“当前版本”显示 `x.y.z-sha-…`，且不显示“落后”。
- Pod 实际镜像是 `harbor…/cyclops/admin:x.y.z-sha-…`。
- 在控制端回滚到上一个构建版本时，镜像跟着回滚。

UAT agent 手动重装成新 chart（`controlPlane.enabled=false`、`agent.enabled=true`），chart 版本用同一个 `x.y.z-sha-…`，不再写镜像 tag。如果那时已经定了把 UAT 搬到 `cyclops-uat` 命名空间，就借这次重装一起搬。

## 改动四：清理 Harbor

### 第一步：删掉不再使用的仓库（一次性，手动）

| 仓库 | 是什么 | 处理 |
| --- | --- | --- |
| `cyclops/admin`、`agent`、`gateway` | 现在的三个镜像 | 保留，旧标签交给保留策略 |
| `cyclops/charts/cyclops-chart` | UAT、预览用的 chart | 保留，同上 |
| `cyclops/charts/sample-app` | `tools/dev/uat-samples.sh` 的示例 chart | 保留，整仓库不清 |
| `cyclops/charts/cyclops` | 旧 chart 名（2.0.1） | 删 |
| `cyclops/db` | 旧版本的数据库迁移镜像，迁移已并入 admin | 删 |
| `cyclops/cli` | CLI 改由 npm 发布 | 删 |
| `cyclops/runner`、`aio`、`cluster`、`mqtt-producer`、`mqtt-subscriber`、`playground` | 旧部署系统和试验用的镜像，仓库里已无引用，现在的 CI 不再构建 | 删 |
| `cyclops/alloy` | 空仓库 | 删 |
| 项目 `cyclops-test`（4 个仓库） | 05 月以后无推送、无拉取 | 整个项目删 |

删之前再查一遍两个集群：除 UAT 外没有工作负载在用 cyclops 项目的镜像，控制端登记的应用也只引用 `charts/cyclops-chart`。

删掉 `charts/cyclops` 和 `db` 后，生产控制端不能再回滚到 0.4.0 之前的 chart（那些版本要拉 `db:<版本>`）。生产已经在 0.4.0，升级前留了数据库备份。

### 第二步：保留策略（改动三确认之后）

对 cyclops 项目下全部仓库生效，满足任意一条即保留，每周日 00:00 执行：

| # | 仓库 | 标签 | 保留条件 | 覆盖谁 |
| --- | --- | --- | --- | --- |
| 1 | 全部 | 名字里不带 `-` 的 | 永远 | `main`、`latest`、旧的正式版本标签 |
| 2 | 全部 | `*-sha-*` | 每个仓库最近推送的 30 个 | main 和 PR 的构建 |
| 3 | 全部 | `*-sha-*` | 最近 14 天内被拉取过 | 还在用的构建 |
| 4 | `charts/sample-app` | 全部 | 最近推送的 1 个 | 示例 chart（标签带 `-`，否则会被全部删掉）。`tools/dev/uat-samples.sh` 要用最新推的版本 |

- `input-*`、`pr-*`、`pilot-*`、`0.0.0-uat.*`、`0.0.0-pr-*` 不匹配任何规则，第一次执行就清掉。Harbor 按制品删：一个制品只要还有一个标签被保留，它身上的其他旧标签也留下。
- 先模拟运行，核对 UAT 正在用的镜像和 chart 都在保留名单里，再正式执行、开定时。
- 不加 youyuan 的“无标签制品保留 1 天”那条：cyclops 推送时就带标签，没有“推了还没打标签”的窗口。
- 已知风险：PR 预览超过 14 天没有新提交、也没有重新拉镜像时，镜像可能被清掉，Pod 重启会拉不到。重跑一次 CI 即可。
- 不可变规则不开：以后 Harbor 里不会再有新的正式版本，构建版本不被覆盖由 CI 保证（已存在就跳过）。

## 顺序

| 步 | 内容 | 依赖 |
| --- | --- | --- |
| 0 | 合并 #43，发 0.5.0 | — |
| 1 | CI 改版本号（改动一、二） | 0 |
| 2 | UAT 控制端和 agent 切到 `-sha-` 版本并验证（改动三） | 1 |
| 3 | 删不用的仓库和 `cyclops-test` 项目 | 可以和 1 并行，不依赖 UAT |
| 4 | 保留策略：模拟运行 → 执行 → 开定时 | 2。提前执行会删掉 UAT 正在用的 `input-*` 镜像 |

## 还没定或没验证的

| 事项 | 说明 |
| --- | --- |
| 发版改成提升 | 本方案不做，见改动二 |
| 保留数量（30 个 / 14 天） | 先按此执行，视情况调整 |
| UAT 搬命名空间 | 不是本方案的一部分；agent 重装时没有一起搬 |
| PR 预览部署 | 预览目前关着（没设 `CYCLOPS_DEPLOY_ENV`），新版本号在预览这条路上还没真跑过 |

## 实施记录（2026-12-10）

| 步 | 结果 |
| --- | --- |
| 0 | #43 合并，0.5.0 发布（Docker Hub 三个镜像和 chart、npm CLI、Action `v0`） |
| 1 | [#45](https://github.com/36node/cyclops/pull/45) 合并。PR 的 CI 构建出 `0.5.0-sha-a36e072`；main 的 CI 构建 `0.5.0-sha-c3d4027` 并部署 UAT |
| 2 | UAT 控制端的 chart、appVersion、Pod 镜像都是 `0.5.0-sha-c3d4027`；控制端里存的 `web.image.tag` 已被 `tag: ""` 清掉。UAT agent 原地升级到同一版本的 chart（新旧渲染只差镜像），重新连上 |
| 3 | 删掉“第一步”表里列的 10 个仓库和 `cyclops-test` 项目 |
| 4 | 保留策略模拟运行两次（第二次改了 `sample-app` 的规则），核对 UAT 在用的镜像和 chart 都在保留名单里后正式执行，开了每周日 00:00 定时。执行后 admin 剩 6 个制品，agent、gateway 各 3 个，两个 chart 仓库各 1 个 |

执行后 UAT 不能再回滚到 `0.0.0-uat.*` 版本；生产控制端不能回滚到 0.4.0 之前的 chart（`db` 仓库已删）。
