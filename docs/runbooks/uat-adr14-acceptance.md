# ADR-0014 UAT 验收记录

- 日期：2026-12-11。
- 环境：`https://cyclops-uat.36node.com`，集群 `k8s-stage`，Kubernetes context `z-aliyun-stage`。
- 基线：main `96bca39`（PR #55）；验收修复：[PR #57](https://github.com/36node/cyclops/pull/57)。
- 测试资源：独立的 `uat-adr14-a`、`uat-adr14-b` 命名空间，测试账号归属，临时限定范围的个人令牌。应用通过 UAT HTTP apply/delete API 部署和删除；凭证、Secrets、卸载调用相同 services 业务入口，并核对真实 Kubernetes 资源。

## 发现并修复

1. agent 在线，但示例 release 和命名空间已经不存在；旧快照过期后应用页误报「集群离线或还没有上报状态」。补充在线心跳后的目标状态查询，区分离线、等待状态及确认未安装。
2. UAT 控制端已更新，独立 agent 仍使用旧镜像。升级 agent，确认支持 `app-cleanup`、`account-registry`。
3. 应用设置页仍把仓库凭证描述为按命名空间管理。改为归属账号维护、自动同步至其名下命名空间。
4. agent 心跳版本写死为 `0.1.0`。改为 chart 注入实际镜像版本，本地运行回退为包版本。

## 已通过

| 项目 | 真实环境结果 |
| --- | --- |
| 账号凭证 | 数据库保存密文，同一账号的两个命名空间均收到完整集合；轮换后两处更新 |
| 归属转让与删除凭证 | 转给空账号后旧凭证移除；删除账号凭证后移除集群副本及受管 default ServiceAccount 引用，保留自定义引用 |
| 私有 chart | 不再使用 agent 旧全局凭证兜底；目标归属账号配置 Harbor 凭证后成功拉取 chart |
| 迁移保护 | 旧命名空间在管理员确认前拒绝启用新默认凭证 |
| 应用 Secrets | `pr-2`、`pr-22` 的 Pod 分别读到各自 Secret 的测试值 |
| 卸载 | 带保留注解的直接 PVC、StatefulSet 自动生成 PVC 均保留 |
| 离线删除 | 停止 UAT agent 后拒删，应用数据库记录保留；测试结束恢复 agent |
| 重启后删除 | 卸载后重启 agent，仍能根据持久归属证据清理 `pr-2` 的两种 PVC，`pr-22` 的卷保留 |
| 已安装应用删除 | CI delete 清理 release、所属 PVC、应用 Secret，完成后移除应用记录 |
| 清理失败重试 | 人为改变测试 PVC 的归属后拒删并保留应用及错误；禁止继续部署；修正归属后重试清理成功 |
| 删除模式 | 前缀通配符令牌范围被拒绝；`deleteNamespace: true` 被忽略，共用命名空间保留；界面无模式入口 |
| 界面 | 仓库凭证入口独立；归属和访问名单分开；删除要求输入应用名并提示数据卷风险；状态修复在内置浏览器确认 |

本记录不代表生产迁移完成。原有 `u-admin`、`uat-demo-web`、`uat-demo-replicas` 的迁移确认仍保留，由管理员核对实际凭证后启用；未自动恢复或删除原示例应用记录。UAT 未配置集中指标和历史日志，不在本次验收范围。
