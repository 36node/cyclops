# ADR-0014 升级与迁移

本次改变了删除应用的含义，并取消共享 Secrets、模式和模板。决策见 [ADR-0014](../adr/0014-app-secrets-registry-credentials-and-deletion.md)。先备份数据库和相关集群 Secret，再安排维护窗口，暂停旧控制端的部署写入。

## 升级顺序

1. 升级 agent：presence 应包含 `app-cleanup`、`account-registry`。新 agent 拒绝旧共享、模板、命名空间删除和命名空间凭证写指令，因此升级期间暂停这些操作。
2. 配置控制端凭证加密密钥，执行 SQL migrations，再启动新版控制端。使用 Helm 安装时自动生成并保留密钥；其他部署见下节。
3. 在集群页核对每个命名空间的归属账号与访问账号。迁移保留原模式的访问账号；`created_by` 是普通账号时回填归属，含令牌说明的审计字符串留空，必须人工指定。转让归属不会改变访问名单。
4. 每个账号在「仓库凭证」页重新录入自己的仓库凭证。旧凭证值不从集群导出到控制端。检查旧命名空间中存在的每个仓库地址：应归属账号默认的重新录入，应用专用的改由 chart 的 `imagePullSecrets` 或自建 ServiceAccount 管理。
5. 把原共享变量分别录入需要的应用 Secrets，修改 chart/values 引用应用的 `cyclops.secretName`，重新部署并验收。旧 `shared-secrets` 和模板 Secret 不会自动删除；核实没有引用后由管理员清理。
6. 确认迁移完整后，在集群的「命名空间」页依次选择「管理」「迁移默认凭证」「确认已迁移」。这一步会用归属账号的完整快照替换默认凭证（包括删除旧地址）。后台自动执行并在 agent 心跳时重试。运维验收时在 `ClusterNamespace` 表核对 `registry_synced_version = registry_version` 且 `registry_error IS NULL`。迁移确认前禁止新部署和账号凭证同步，不影响现有 Pod 运行。

数据库暂留 `NamespacePattern` 和 `NamespaceSecret` 作为迁移清单，旧共享/模板写入口已停用；后续确认迁移结束后才能删表。旧令牌前缀范围转换成迁移时已登记命名空间的精确列表；没有匹配项则变为拒绝所有的哨兵范围，绝不变成无限制令牌。

## 加密密钥

控制端配置 `REGISTRY_CREDENTIAL_KEYS`，内容为 key id 到 32 字节 base64 密钥的 JSON 映射，`REGISTRY_CREDENTIAL_ACTIVE_KEY` 选择新写入使用的 key id（默认 `v1`）。使用密码学随机源生成密钥，不使用示例值。密钥与数据库分开保管、单独备份，不写入 Git、日志或公开 values。

Helm 将其放在保留的 `<release>-secrets` 中，升级沿用已有值；删除这个 Secret 会丢失解密能力。Docker/其他部署通过 Secret 管理系统注入这两个环境变量。

轮换时先把新 key 加入映射并更改 active id，保留旧 key；账号重新设置每份凭证后，新记录使用新 key。核实没有旧 key 的密文（密文 JSON 的 key 字段为 key id）后才能移除旧 key。缺少解密 key 时后台会记录同步错误，不会静默覆盖为空凭证。应用 Secrets 仍由客户端用 agent 公钥加密，不使用这组密钥。

## 删除与恢复

- 卸载仅执行 Helm 卸载，应用 Secret 保留，PVC 是否保留由 chart 决定。
- 删除应用先在数据库留下删除标记，阻止后续部署/修改。agent 持久化资源清单，卸载，再按精确资源名、应用归属、UID 清理 PVC 和应用 Secret；成功后才删除应用及版本记录。
- 清理失败可能已经删除部分资源，不能保证集群事务回滚；数据库记录仍保留，重试会跳过已不存在的资源。离线或旧 agent 无法开始删除。
- 升级前已卸载且没有归属清单的应用，自动清理拒绝猜测卷归属。管理员须人工核对残留卷并处理；不要用 release 前缀批量删除，也不要伪造 UID 归属。
- 清单 ConfigMap 作为删除墓碑保留，防止迟到命令恢复旧应用；它不含 Secret 值。不要在旧请求可能重放时删除墓碑。
- 删除的是 PVC；底层 PV/云盘是否销毁由 StorageClass/PV reclaim policy 决定。`Retain` 的底层存储需要基础设施管理员另行处理。
- Action 和 CLI 删除应用时保留命名空间。使用共享命名空间部署 PR 时，应用名称仍须唯一。

## 验证

确认账号凭证新增、更新、删除和归属转让都会同步全部名下命名空间，default ServiceAccount 保留非 Cyclops 的引用；离线后上线能修复失败。已有 Pod 不会因凭证同步自动重启，自建 ServiceAccount 不会自动继承默认凭证。

删除验收同时放置 `pr-2` 和 `pr-22` 的卷，验证卸载后、agent 重启后和失败重试时只清理目标应用。任何 UID/归属冲突均应拒绝删除并保留应用记录。
