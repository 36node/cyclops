---
name: admin-feature
description: 在 Cyclops 管理后台（apps/admin）新增或修改一个功能页面时使用：从规格、services 业务函数、server action 到页面组件的分层做法。
---

# admin 功能开发

## 先读

- 功能的当前行为和验收标准：`docs/specs/current/`；新功能先写 `docs/specs/<YYYYMM-NN-slug>/spec.md`。
- 相关模块设计：`docs/architecture/<模块>/`，术语看 `docs/glossary.md`。
- `apps/admin/AGENTS.md`、`services/AGENTS.md`。

## 分层

1. **业务逻辑放 services**：在 `services/<域>/` 写业务函数，从该域 `index.ts` 导出。需要数据库用 `@repo/db`，需要外部系统用 `@repo/prometheus`、`@repo/kubernetes`、`@repo/loki` 等 client 包，配置从 `@repo/config` 读。业务错误定义成该域 `errors.ts` 里的 `Error` 子类。
2. **admin 只做适配**：
   - 读数据：页面（server component）直接调用 `@repo/services/<域>`。
   - 写操作：在路由目录或 `features/<模块>/` 下写 `action.ts`，文件以 `"use server"` 开头，用 `@/lib/action` 的 `createAction` 包装；会话从 `@/stargate` 的 `loadSession` 或 `@/lib/require-session` 拿；完成后 `revalidatePath` 受影响的页面。
   - 错误码到提示文案的映射加在 `apps/admin/error-map.ts`。
3. **页面组件**：
   - 路由放 `app/(authenticated)/<路径>/`；详情抽屉用 `@detail/` 拦截路由，参考已有的 `applications`、`monitoring`。
   - 模块内共用的组件、hooks 放 `features/<模块>/`，从模块 `index.ts` 导出。
   - 组件优先用 `@repo/ui`（shadcn）和 `@repo/next-table`，不要在页面里重写已有组件。

## 不要做

- 不要在 admin 里直接 import `@repo/db`、`@repo/redis`、`@repo/queue` 或外部系统 client；`pnpm lint:deps` 会报错。
- 不要往 `.dependency-cruiser-known-violations.json` 里加条目来让 lint 通过（基线已清空）。

## 验证

- 在 `apps/admin` 下 `just check`，在根目录 `just check`。
- `just dev` 起本地服务，在浏览器里走一遍 spec 里的验收场景。
