# ADR-0005：cyclops 不内置镜像仓库，也不绑定某一家仓库

- 状态：已采纳（2026-12-05）
- 调整：[ADR-0004](./0004-app-is-a-chart-in-a-namespace.md) 第 9 条的菜单（去掉「镜像仓库」）

## 背景

管理后台有一个「镜像仓库」页：用控制端环境变量里的一个 Harbor 管理员账号，按一份配置文件里的项目清单，浏览项目、镜像、标签，并发起镜像推送任务。应用页的 chart 版本列表也借用这套代码，所以只有这一个 Harbor 里登记过的项目能列出版本。

用下来的问题：

- 浏览仓库是仓库产品自己的功能（Harbor、Docker Hub、ghcr 都有界面），cyclops 重做一遍只能做个子集。
- 它把 cyclops 和一个特定的 Harbor 绑在一起：别家的仓库接不进来，「平台镜像仓库」成了一个有特殊待遇的概念。
- 控制端因此要保存仓库的管理员密码，和「凭证只存在集群里」（ADR-0004）的方向相反。

## 决定

1. **cyclops 里没有「仓库」这个对象。** chart 地址就是一串 `oci://…`，哪家的仓库都一样对待。管理后台去掉「镜像仓库」页和它的接口。
2. **仓库只以「凭证」的形式出现。** 需要登录的仓库，由用户在「凭证与 Secrets」里按「集群 × 命名空间」加仓库凭证；凭证只存在集群里，由 agent 使用。我们自己的 Harbor 也不例外。
3. **chart 版本列表由 agent 去问仓库**（指令 `chart.versions`，OCI 标准的标签列表接口，只需要拉取权限），用的是拉 chart 时的同一条凭证。控制端不再直接访问任何仓库。
4. **agent 安装时的 `registry.existingSecret` 保留**，定位是「集群管理员给整个集群配的默认凭证（可选）」：命名空间里没有匹配的凭证时才用它。它不绑定哪一家仓库。

## 后果

- 版本列表对任何 OCI 仓库都可用；代价是集群不在线、agent 版本旧时列不出来，界面退回手填版本号。
- 同一条仓库凭证也用于拉镜像：agent 把凭证 Secret 登记到命名空间 `default` 服务账号的 `imagePullSecrets` 上，用这个账号的新 Pod 自动带上。chart 自己建服务账号的，由用户在 values 里引用这个 Secret。按命名空间而不是按应用生效，和拉 chart 的范围一致。
- **镜像推送任务和 runner 一起删除**（2026-12-05，确认没有人在用）。删掉的有：`apps/runner`、`packages/queue`（BullMQ）、`@repo/services` 的 `container` 和 `task` 两个域、admin 的上传和任务接口、数据库里的 `Task`、`TaskLog` 两张表、控制端的 `HARBOR_*`、`CYCLOPS_CONTAINER_REGISTRY_CONFIG_PATH`、`SHARE_PATH`、`UPLOAD_SIZE_LIMIT` 配置项、本地开发用的 Bull Board，以及 runner 这个发版组件。要把镜像文件传进仓库，用 docker 命令行或仓库自己的界面。
- 控制端从此不持有任何仓库的账号。Redis 还在，只剩健康检查和测试桩在用，是否保留另行决定。
- 两张表是在 schema 里删的：对已有的数据库，`prisma db push` 发现要丢数据会停下来，要人确认后才删。生产的 chart 把 `db push` 放在 web 的 initContainer 里，所以**升级控制端之前要先处理这两张表**（当时 `db push` 用单独的 db 镜像，现在用 admin 镜像，见 [ADR-0007](./0007-release-artifacts.md)）（见 [控制端手册](../runbooks/control-plane.md)）。
- 线上 stage 的 agent 还配着集群级的默认凭证（一个只读的 Harbor 机器人账号），旧链路部署的应用也靠它。是否改成全部走命名空间凭证，由运维决定，和代码无关。
