# admin

Cyclops 管理后台：Next.js 16（App Router、Turbopack）+ React 19 + Tailwind 4，UI 来自 `@repo/ui`（shadcn）。登录走 Stargate（`stargate.ts`）。

## 目录

- `app/`：路由。`(authenticated)/` 需要登录，`(unauthenticated)/` 是登录页；`@detail/` 是拦截路由实现的详情抽屉；`api/` 是 Route Handler（SSE、上传、webhook、CI runner API）；`health/` 是健康检查
- `features/<模块>/`：各业务模块的页面组件、hooks、server action 的共用部分，从模块的 `index.ts` 导出
- `components/`：跨模块的通用组件
- `lib/`：`createAction`（server action 包装）、revalidate 工具等
- `env.ts`：admin 的环境变量（t3 env + Zod）
- `data/`：本地配置文件（容器仓库项目、消息流等），路径由环境变量指定

## 规则

- 业务逻辑和数据访问放在 `@repo/services`，admin 只做会话、参数校验、调用 services、把错误转成提示。
- server action 文件以 `"use server"` 开头，用 `@/lib/action` 的 `createAction` 包装，返回 `ActionResult`；错误码到提示文案的映射在 `error-map.ts`。
- 从 services 拿当前用户、权限：`@repo/services/auth`；会话：`@/stargate` 的 `loadSession`，或 `@/lib/require-session`。
- 写操作完成后只 `revalidatePath` 受影响的页面，不要整站刷新。
- 不要直接 import `@repo/db`、`@repo/redis`、`@repo/queue` 和外部系统 client；现有的 `@repo/prometheus`、`@repo/loki` 引用是已知违规，不要新增，需要的类型和函数从 `@repo/services/cyclops` 转出。
- 样式用 Tailwind 和 `@repo/ui` 的组件，不要在页面里重写已有组件。
- 环境变量从 `@/env` 读；新增变量同时更新 `env.ts` 和根目录 `.env.example`。

## 改之前先读

- 应用部署、日志：`docs/architecture/application/deploy.md`、`deploy-logs.md`
- 应用状态和服务控制：`docs/architecture/application/status/service-control.md`
- 实例详情的数据来源：`docs/architecture/application/instance/data-sources.md`
- 监控页面的指标：`docs/architecture/monitoring/*/promql-mapping.md`
- 消息流：`docs/architecture/tools/message-stream.md`
- 功能当前的行为和验收标准：`docs/specs/current/`
- 术语：`docs/glossary.md`

## 命令

在本目录：`just dev`（端口 3000）、`just check`（biome + typecheck）、`just build`（standalone 构建）。
脚本通过 `dotenv/config` 读取本目录的 `.env`，它是根目录 `.env` 的软链（由 `postinstall` 创建）。
