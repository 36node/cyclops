# @repo/services

业务服务层，封装底层 API SDK，对上层应用提供统一的业务接口。

## 环境变量

环境变量通过 `@t3-oss/env-nextjs` 进行校验，定义在 `env.ts` 中。

| 变量名                | 必需 | 默认值                                     | 说明                  |
| --------------------- | ---- | ------------------------------------------ | --------------------- |
| `STARTGATE_ENDPOINT`  | 否   | `https://auth.cyclops-uat.36node.com` | Stargate 服务端点     |
| `STARTGATE_API_KEY`   | 否   | `abcdefg`                                  | Stargate API Key      |
| `STARGATE_JWT_SECRET` | 否   | `abcdefg`                                  | Stargate JWT 签名密钥 |

> 所有变量均提供了开发用默认值，生产环境请务必通过 `.env` 或部署平台注入真实值。

## 模块

| 目录/文件 | 说明                                      |
| --------- | ----------------------------------------- |
| `auth/`   | 认证与权限服务（基于 `@36node/auth-sdk`） |
