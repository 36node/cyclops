/**
 * 依赖方向规则，见 AGENTS.md 和 docs/plans/archive/2026-11-03-monorepo-restructure.md 阶段 2d。
 *
 * 现有违规记在 .dependency-cruiser-known-violations.json，`pnpm lint:deps`
 * 只对新增违规报错。清掉一项违规后，用 `pnpm lint:deps:baseline` 重新生成基线。
 */

"use strict";

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      comment: "不要引入循环依赖",
      from: {},
      to: { circular: true },
    },
    {
      name: "repo-deps-declared",
      severity: "error",
      comment:
        "用到的 @repo/* 包必须写进本包 package.json（解析不到通常是没声明）。packages/ui 的自引用靠 admin 的 tsconfig 别名解析，暂时放行",
      from: { pathNot: "^packages/ui/" },
      to: { couldNotResolve: true, path: "^@repo/" },
    },
    {
      name: "packages-independent",
      severity: "error",
      comment:
        "packages/ 下的包要能脱离业务单独使用，不得依赖 services/ 和 apps/",
      from: { path: "^packages/" },
      to: { path: "^(services|apps)/" },
    },
    {
      name: "services-no-apps",
      severity: "error",
      comment: "services/ 不得依赖 apps/",
      from: { path: "^services/" },
      to: { path: "^apps/" },
    },
    {
      name: "domain-via-index",
      severity: "error",
      comment: "services 的业务域之间只通过对方的 index.ts 调用",
      from: { path: "^services/([^/]+)/", pathNot: "^services/scripts/" },
      to: {
        path: "^services/[^/]+/",
        pathNot: ["^services/$1/", "^services/[^/]+/index\\.ts$"],
      },
    },
    {
      name: "apps-no-data-layer",
      severity: "error",
      comment: "apps 经由 @repo/services 访问数据，不直接用 db、redis、queue",
      from: { path: "^apps/" },
      to: { path: "^packages/(db|redis|queue)/" },
    },
    {
      name: "apps-no-clients",
      severity: "error",
      comment: "apps 经由 @repo/services 访问外部系统，不直接用 client 包",
      from: {
        path: "^apps/",
        pathNot: "^apps/(mqtt-(producer|subscriber)|agent)/",
      },
      to: { path: "^packages/(prometheus|loki|kubernetes|ceph|mqtt)/" },
    },
    {
      name: "mqtt-producer-clients",
      severity: "error",
      comment: "mqtt-producer 是 MQTT 桥，只能直接用 @repo/mqtt",
      from: { path: "^apps/mqtt-producer/" },
      to: { path: "^packages/(prometheus|loki|kubernetes|ceph)/" },
    },
    {
      name: "agent-clients",
      severity: "error",
      comment:
        "agent 跑在目标环境里，不依赖 cyclops 的业务层和数据层，只能直接用 @repo/mqtt",
      from: { path: "^apps/agent/" },
      to: {
        path: "^(services/|packages/(prometheus|loki|kubernetes|ceph|config)/)",
      },
    },
    {
      name: "gateway-standalone",
      severity: "error",
      comment:
        "gateway 是独立的无状态服务，不依赖 cyclops 的业务层、数据层和 client 包；凭证通过 HTTP 交给 admin 校验",
      from: { path: "^apps/gateway/" },
      to: { path: "^(services|packages)/" },
    },
    {
      name: "mqtt-subscriber-clients",
      severity: "error",
      comment:
        "mqtt-subscriber 是 MQTT 到 Loki 的桥，只能直接用 @repo/mqtt、@repo/loki",
      from: { path: "^apps/mqtt-subscriber/" },
      to: { path: "^packages/(prometheus|kubernetes|ceph)/" },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: {
      path: "(^|/)(node_modules|dist|\\.next|\\.turbo|generated|storybook-static)/",
    },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
      extensions: [".ts", ".tsx", ".js", ".mjs", ".cjs", ".json"],
    },
  },
};
