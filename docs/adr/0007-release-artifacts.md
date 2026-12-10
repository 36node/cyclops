# ADR-0007：发布产物：3 个镜像发 Docker Hub，CLI 发 npm

- 状态：已采纳（2026-12-08）；独立版本规则由 [ADR-0009](./0009-unified-release-version.md) 调整为统一版本；数据库发布方式由 [ADR-0010](./0010-prisma-migrate-deploy.md) 调整为官方 Prisma Migrate
- 调整：[ADR-0001](./0001-monorepo-structure.md)（`db` 不再单独发版、出镜像）、[ADR-0002](./0002-declarative-deploy-with-agents.md) 待定项里 `apps/aio` 的去留

## 背景

仓库公开以后，发布产物还都推在内部的 Harbor 上，外部用户拉不到。产物也太多：每次发版要出 admin、db、agent、gateway、cli、aio 6 个镜像，外加 2 个 chart。

- db 镜像只在 chart 里当 initContainer 执行一次 `prisma db push`，它和 admin 总是一起部署，schema 必须和 admin 的版本对上，分开发版反而要多管一层版本对应。它的基础镜像（装了 prisma 的 node）也是 Harbor 上的私有镜像。
- cli 镜像只是为了让 deploy action 用 `docker run` 跑 CLI。CLI 本来就是一个打包好的 Node 脚本，在 CI 和本机直接执行就行，不该依赖 docker。
- aio 镜像把 admin、Postgres、Redis 用 runit 塞进一个容器，没有 EMQX 和 gateway，经 agent 的功能（部署、日志、Secret）都用不了，还是发版时最大、最慢的构建。

## 决策

1. **镜像只发 3 个，名字是 `36node/<项目>-<组件>`**：
   - `36node/cyclops-admin`：管理后台。镜像里的 `/app/db` 带着 schema、Prisma 的 schema engine 二进制和 `schema-push.mjs`，chart 的 initContainer 用同一个镜像（`workingDir: /app/db`）执行 `node schema-push.mjs`，效果和 `prisma db push` 一样。镜像里不带 Prisma CLI：完整的 CLI 装下来约 250MB（Studio、本地开发库等），同步 schema 只用得到 20MB 出头的 schema engine，脚本按 CLI 的方式直接调用它。engine 的版本取自 `packages/db/package.json` 里的 prisma。
   - `36node/cyclops-gateway`：观测数据网关，仍然单独一个镜像、单独一个 Deployment。它承接所有集群的写入流量，要能单独扩容，不能拖慢管理后台。
   - `36node/cyclops-agent`：跑在目标集群里，要能兼容多个控制端版本，镜像要小，单独发版。
2. **正式发版发 Docker Hub 的 `36node` 组织**，以后开源项目都放在这个组织下。PR 和预发的镜像、chart 仍然只推内部 Harbor，不推 Docker Hub。发版在 GitHub 托管的 runner 上跑。
3. **chart 也发 Docker Hub（OCI），名字加 `-chart` 后缀**（2026-12-10 起只发 `cyclops-chart`，agent 并进来了，见 [ADR-0012](./0012-one-chart-with-switches.md)）：`36node/cyclops-chart`、`36node/cyclops-agent-chart`。Docker Hub 只有一层路径，helm 推 OCI 时仓库名就是 chart 名，`cyclops-agent` 会和 agent 镜像撞名、tag 互相覆盖。后缀规则统一，不用逐个判断会不会撞。改 chart 名不影响已有部署：模板里没有用 `.Chart.Name`，release 名也和 chart 名无关。
4. **控制端 chart 打包时写上 gateway 的版本**：gateway 独立发版，`cyclops.tag` 回落到 `Chart.appVersion`（admin 的版本）会拉不到镜像，所以发版时把 `.release-please-manifest.json` 里 gateway 的版本写进 `gateway.image.tag`。
5. **CLI 不出镜像，发 npm 包 `@36node/cyclops-cli`**，命令是 `cyclops`，要求本机有 Node 22。tsup 已经把依赖都打进了 `dist/index.js`，发出去的包没有运行时依赖。deploy action 改成直接执行 CLI：先准备 Node，再从 npm 装 `cli-version`；cyclops 自己的 CI 用 `cli-path` 指向这次构建的 CLI。
6. **删掉 aio，不用 K8s 的部署方法写成文档**（[用 Docker 部署控制端](../runbooks/docker.md)）：用 docker compose 把官方的 Postgres、Redis、EMQX 镜像和 admin（一次性的 db-push 和 web）接起来，gateway 可选。接线和 helm 安装一致，经 agent 的功能都能用。compose 文件和生成密钥的脚本都写在文档里，仓库里不再有 aio 的目录和名字；密钥随机生成，不放默认值。
7. **release-please 组件只剩 admin、agent、gateway、cli**，去掉 db 和 aio。
8. **仓库加 MIT 许可证**，npm 包、镜像标签都标 MIT。

## 否掉的方案

- **发 GHCR**：用 `GITHUB_TOKEN` 就能推、和仓库放在一起，但我们要把所有开源项目统一放在 Docker Hub 的 `36node` 组织下，方便管理；用户也更熟悉 Docker Hub 的地址。
- **CLI 编译成自带运行时的单个二进制（bun / Node SEA）**：本机不用装 Node，但每个平台一个 50～100MB 的文件，要多维护一套交叉编译和安装脚本。用 CLI 的都是开发者和 CI，要求装 Node 22 可以接受，npm 是 Node 命令行最通行的分发方式。
- **CLI 并进控制端镜像，action 用 `docker run 36node/cyclops-admin cli …`**：版本和控制端天然一致，但还是要 docker，本机用起来也别扭；控制端镜像还要多带一个 helm。
- **gateway 并进 admin 镜像或 admin 进程**：镜像能少一个，但网关的流量和管理后台混在一起，也没法单独扩容；它本来就不依赖任何 `@repo/*` 包。
- **保留 db 镜像**：多一个镜像、多一套版本对应，只为跑一条 `prisma db push`。
- **admin 镜像里带完整的 Prisma CLI**：镜像多约 240MB。CLI 的依赖在加载时就要用到，裁不掉（删掉 Studio 或本地开发库，`prisma --version` 都跑不起来）。
- **改成 migration SQL 文件加轻量执行器**：运行镜像里几乎不用加东西，但要改掉「没有 migration 文件、直接 push」的做法，现有的库还要做一次基线。Prisma 8（还在候选版）换了一套迁移命令，等它定型再考虑。

## 后果

- 三个镜像都用 Alpine 自带的 nodejs 包而不是 node 官方镜像，Node 的大版本跟着 Alpine 分支走（3.23 是 Node 24），工具链和 CI 也用 Node 24。amd64 的拉取 / 落盘体积：admin 约 61MB / 174MB，gateway 约 30MB / 78MB，agent 约 67MB / 199MB（其中 helm 和 kubectl 共 120MB）。
- admin 运行时不做图片优化（`images.unoptimized`），镜像里不带 sharp，图片提交前自己压成 avif。
- schema engine 在 admin 镜像里占约 21MB。`schema-push.mjs` 用的是 schema engine 的内部接口，没有公开文档，升级 prisma 时可能变：engine 的版本锁定在 `packages/db/package.json`，CI 每次用 `tools/ci/check-schema-push.sh` 核对脚本的结果和 Prisma CLI 一致。升到 Prisma 8 时这部分要重做。
- 只改 `packages/db`（schema）的提交不再触发发版，和 `services/` 一样。schema 变更要随 admin 发版：同一个 PR 里要有落在 `apps/admin` 下的 `feat` / `fix` 提交。
- 发版要用到 3 个 secret：`DOCKERHUB_USERNAME`、`DOCKERHUB_TOKEN`、`NPM_TOKEN`。`HARBOR_*` 只用于 `ci.yml` 推 PR 和预发镜像。
- Docker Hub 对匿名拉取按 IP 限频。
