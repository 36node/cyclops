# ADR-0003：只支持 K8s 集群，用 GitHub Action 触发部署，Secret 只留在目标集群

- 状态：已采纳（2026-12-02）
- 部分取代：[ADR-0002](./0002-declarative-deploy-with-agents.md) 第 1–4、7、8 条里关于 docker 主机和 compose 的部分；第 2 条里「调 cyclops webhook 登记版本」改为由 action 调部署 API，并定下它「待定」里的 Secret 管理方式
- 实施计划：[只支持 K8s、Action 触发、Secret 管理](../plans/2026-12-02-k8s-only-action-secrets.md)

## 背景

ADR-0002 为了另外两台机器支持了两种部署目标：K8s 集群（helm）和 docker 主机（compose）。实现下来，两种目标在执行器、状态上报、日志、采集配置、界面上都要各做一遍。同时有三件事一直没定：部署由什么触发、应用的 Secret 放哪、部署这一步要不要让大模型参与。

## 决策

1. **部署目标只有 K8s 集群。** 去掉 docker 主机和 compose 类型。另外两台机器装 K3s，作为普通集群接入。界面和文档里的「环境」改叫「集群」：一个集群一个 agent。
2. **部署方式先只支持 Helm。** Kustomize 以后再加：协议里多一种类型，agent 多一个执行器。它没有 release 的概念，历史、回滚、卸载、清理多余资源都要另外实现，到时单独写决策。
3. **部署由 GitHub Action 触发，也可以在 cyclops 里手动部署。**
   - 提供一个 cyclops action，应用仓库在自己的 workflow 里、镜像构建完之后调用。部署到哪个集群、用哪个 profile、镜像 tag 是什么，都在 action 的参数里指定。
   - 不用 GitHub webhook：push 的时候镜像还没构建出来，cyclops 还得有读仓库的权限。
   - `.cyclops/` 里不写目标集群。集群写在 workflow 里，而 workflow 也在仓库里，所以真正的限制是 cyclops 签发的应用 token：签发时必须指定它能部署到哪些集群。
   - 手动部署（选版本、选集群、回滚）在 cyclops 界面里做，和 action 走同一个部署 API。
4. **应用的 Secret 在 cyclops 里管理，但值只留在目标集群。**
   - 每个集群的 agent 有一对密钥，私钥留在集群里，公钥交给 cyclops。
   - 在 cyclops 界面里录入时，浏览器用目标集群的公钥把值加密后再提交。cyclops 只转发密文，不保存值，也不保存密文；只记有哪些变量名、谁在什么时候改的。
   - agent 解密后写成目标 namespace 里的 K8s Secret。部署指令里不带任何 Secret。
   - 应用仓库只声明需要哪些变量名。录入后界面上不再显示值。
5. **大模型不参与部署的执行。** agent 只执行固定的指令。大模型以后可以用在只读、给建议的位置（解释部署失败的原因、生成初版部署配置），那是另外的功能，不在部署链路上。

## 否掉的方案

- **GitHub webhook 触发**：见第 3 条。
- **在 `.cyclops/` 里写 `cluster`**：任何能改仓库的人都能把目标改成生产集群；一个应用通常要部署到多个集群，单个字段也表达不了。
- **Secret 加密后存在 cyclops 的数据库里，部署时解密下发**（本文最初的方案，同一天改掉）：cyclops 要保管一把主密钥，数据库和备份里有全部 Secret，下发时 broker 能看到明文。
- **Secret 加密后放仓库（SOPS / sealed-secrets）**：每个集群要管一把密钥，轮换和新人上手成本高。
- **接 external-secrets**：要多运维一套密钥系统，现在的规模不值得。
- **让大模型决定执行什么**：agent 有集群管理员权限，而大模型的输出不可预测、不可复现，仓库内容还会进到提示词里，等于任何能提交代码的人都可能诱导它执行别的操作。
- **保留 docker 主机支持**：只为两台机器维护第二套执行、上报和采集。

## 后果

- 删除：agent 的 compose 执行器和 `compose.yaml`、docker 主机的 Alloy 配置、`apps/sample-app-compose`、协议和 CLI 里的 compose 类型、界面里按类型区分的逻辑、e2e 里的 docker 环境。
- agent 只以 helm chart 一种形式分发。数据库里的部署类型枚举保留 `COMPOSE` 这个值（不再写入），按改 schema 的约定以后再删。
- 新增：cyclops action；agent 的密钥对、浏览器端加密、设置和删除 Secret 的指令；应用 token 增加「允许部署到哪些集群」。
- Secret 的明文只出现在录入的浏览器和目标集群里。cyclops 的数据库、备份、日志和 broker 里都没有。
- 这防不住 cyclops 本身被攻破：能下发部署指令的人可以部署一个读取 Secret 的应用，因为 agent 是集群管理员。它防的是数据库和备份泄露、broker 被旁观、日志误打印。
- 私钥跟着集群走。集群重建后，这个集群的 Secret 要重新录入；cyclops 帮不上忙，因为它什么都没存。
- 同一个值用于多个集群时，要对每个集群各加密一次（界面上一次勾选多个集群，由浏览器分别加密）。
- 浏览器的加密接口只在 HTTPS 下可用，控制端必须走 HTTPS。
- 多集群界面（ADR-0002 第 8 条）简化：所有集群的页面相同，不再需要按环境能力显示或隐藏页面。
- 另外两台机器上的 K3s 由集群仓库负责安装，不在 cyclops 的范围内。两台机器组不成高可用的 K3s（需要 3 个 server 节点），是一个集群还是两个单节点集群要在安装前定，见实施计划。
