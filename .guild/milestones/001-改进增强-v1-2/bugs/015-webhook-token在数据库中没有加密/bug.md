---
no: 15
type: "BUG"
title: "webhook token在数据库中没有加密"
assigneeId: "vO8U-ND0rKAuZFfTd5ySJ"
ownerId: "LKfhIpbHvTEm8oczF5SSq"
status: "CLOSED"
level: 1
milestone: "改进增强 v1.2"
milestoneNo: 1
createdAt: "2026-07-01T01:30:12.848Z"
updatedAt: "2026-07-19T03:28:58.541Z"
---

# webhook token在数据库中没有加密

## 问题描述

当前 `ApplicationHook` 的 webhook token 以完整明文保存在数据库中。该 token 属于 bearer credential，持有者可以触发对应应用重新部署，并查询相关任务状态和日志。

如果数据库、备份、只读账号或排障导出泄露，明文 token 会直接变成可用 webhook URL，攻击者无需额外解密或猜测即可调用公开 hook 接口。

## 修复方案

对 token 中的 secret 部分做可逆加密，保留 `applicationId` 明文用于排查和关联应用。不额外存储 hash。

建议存储结构：

- `applicationId`：明文存储，继续作为应用关联标识。
- `encryptedSecret`：secret 部分密文。
- `tokenNonce`：每次生成 token 时随机生成的 nonce/IV，明文存储。
- `tokenTag`：AES-GCM 等 AEAD 算法的认证标签。

加密要求：

- 使用随机 nonce，不使用 `applicationId` 作为 IV。
- 使用 `applicationId` 作为 AAD，确保密文与应用绑定，防止数据库中跨应用搬移密文后仍能解密。
- 加密 key 来自环境变量或 KMS，不存入数据库。
- regenerate token 时重新生成 secret 和 nonce，并覆盖旧密文。

管理页面需要展示完整 webhook URL 时，由服务端解密 secret 后拼接：

`wht-<applicationId>-<secret>`

## 期望结果

数据库中不再保存完整明文 webhook token。即使数据库内容泄露，攻击者也不能直接得到可用 webhook URL。

## 验收标准

- 新生成的 webhook token 不再以完整明文存储。
- regenerate 后旧 token 立即失效。
- 使用正确 token 仍可触发部署。
- 使用错误 token、篡改 secret、篡改 `applicationId` 或搬移密文到其他应用时均验证失败。
- 文档更新说明 token secret 使用随机 nonce 加密，`applicationId` 作为 AAD。
