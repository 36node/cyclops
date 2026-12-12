# ADR-0004：应用是命名空间里的一个 chart，在界面上创建

- 状态：已采纳（2026-12-04）
- 部分取代：[ADR-0002](./0002-declarative-deploy-with-agents.md) 第 2 条（应用用仓库里的 `.cyclops/` 声明）和 [ADR-0003](./0003-k8s-only-action-trigger-secrets.md) 第 3 条里「部署的入口是 action」：这两条的做法保留、仍然可用，但不再是创建应用的入口
- 实施计划：[应用 = 命名空间里的一个 chart](../plans/2026-12-04-app-as-chart-in-namespace.md)

## 背景

ADR-0002 的应用要在自己的仓库里写 `.cyclops/`，用 CLI 发布版本，再在 cyclops 里部署。实际用下来：

- 一个已经有 helm chart 的应用，要再学一套声明格式（服务、变量、profile）才能上 cyclops。
- 应用、版本、集群、profile 四个概念交叉，界面上是一张「应用 × 集群 × profile」的表，新用户看不懂自己的东西在哪。
- 所有登录的人都能看到并操作全部应用，没有隔离。

## 决策

1. **应用 = 一个 helm chart 在一个集群的一个命名空间里的一次安装。** 在界面上创建：填名称、chart 的 `oci://` 地址、集群与命名空间、Helm values、Secrets。不要求应用仓库里有 `.cyclops/`。
2. **id 和名称分开。** id 是 `app_` 加 6 位小写字母数字，创建前生成，不可改；名称由用户填，可以重名。集群里的 helm release 名是 `<名称>-<id 后 6 位>`，创建后不变。
3. **配置就是 Helm values 的 YAML 原文。** 存在应用上，可以随时改，下次部署生效。不再有变量、profile 这些中间概念。
4. **每次部署是一条不可变的记录**：当时的 chart 版本和 values。回滚 = 按一条成功的记录重新部署，并把应用上的 values 改回那一版。
5. **隔离和权限的单位是命名空间。** 每个账号在每个集群有一个个人命名空间 `u-<账号>`；能用一个命名空间的账号，能看到并操作里面的全部应用。管理员可以建共享命名空间并指定账号。团队、成员管理以后再做，到时落在命名空间上。（[ADR-0013](./0013-namespaces-without-kinds.md) 去掉了个人 / 共享的区分：命名空间都可以加多个账号，管理员能用全部命名空间。）
6. **chart 要守三条约束，agent 在部署前用 `helm template` 检查，不通过就拒绝：**
   - 只有命名空间级的资源（不能有 Namespace、ClusterRole 这类集群级资源）；
   - 资源不能写别的命名空间；
   - 资源名都以 release 名开头。

   后续调整见[资源命名规格](../specs/202612-01-optional-release-prefix/spec.md)。

   第三条让「这个应用的 Pod」可以只靠名字前缀认出来，监控和告警按 `cluster + namespace + Pod 名前缀` 过滤，不需要 chart 配合打标签。
7. **命名空间由 agent 建**，并打上 `cyclops.36node.com/managed=true`；不再用 `helm --create-namespace`。受保护的命名空间仍然拒绝。
8. **Secrets 沿用 ADR-0003 第 4 条的机制**：值在浏览器里用集群公钥加密，只存在集群里的 Secret `<release>-cyclops-secrets`，部署时把这个名字填进 values 的 `cyclops.secretName`。
9. **菜单按角色给。** 管理员：集群监控、应用管理、凭证与 Secrets。普通用户没有集群监控。（原来还有「镜像仓库」，[ADR-0005](./0005-no-built-in-registry.md) 去掉了。）

## 实现上的取舍

- 部署链路不另写一套。界面上创建的应用每次部署会生成一条 `Release`（`appId` 是应用的内部标识 `app-xxxxxx`，profile 固定为 `default`，带当时的 chart 版本和 values），再走 ADR-0002 的 `createDeployment`。状态上报、日志、服务操作、Secret 都和 `.cyclops/` 应用共用。
- 协议版本不变：部署指令多一个可选的 `policy` 字段（有它才做第 6、7 条），多一条读 chart 默认值的指令 `chart.values`。旧 agent 收到带 `policy` 的指令会忽略它，所以**先升 agent 再用新界面部署**。

## 否掉的方案

- **按应用隔离（每个应用单独授权）**：授权关系是「账号 × 应用」，应用一多就管不过来；Secret、仓库凭证这些本来就是按命名空间生效的。
- **让 chart 打固定标签来认应用的 Pod**：要改每一个 chart，第三方 chart 改不了。
- **在控制端渲染 chart 做检查**：控制端要能访问每个应用的 chart 仓库和凭证；而 agent 本来就要拉 chart，并且「哪些 kind 是命名空间级的」只有目标集群自己知道（CRD）。

## 还没做的

- agent 仍然用 `cluster-admin` 执行 helm，隔离靠部署前检查。下一步是让 agent 用只在目标命名空间里有权限的身份执行。
- helm hook 创建的资源、StatefulSet 的 PVC（名字是 `<模板名>-<Pod 名>`）不在 `helm template` 的检查范围里。
- 共享 Secrets（一个命名空间里多个应用共用）和按命名空间管理的 chart 仓库凭证已经实现（2026-12-05，见[应用管理规格](../specs/current/apps/index.md)）：各存成命名空间里的一个 K8s Secret，值在浏览器里用集群公钥加密。仓库凭证只在 agent 拉 chart 时用，按 chart 地址里的仓库地址整串匹配；匹配不到时沿用运维配在 agent 上的凭证。共享 Secrets 改动后不会自动重启引用它的应用。
- 沿用旧接口的操作（日志、服务操作、Secret）只检查了登录，没有按命名空间再查一次权限；现在只有本地管理员一个账号，接入多账号之前要补上。
