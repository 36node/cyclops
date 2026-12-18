# Changelog

## [0.13.0](https://github.com/36node/cyclops/compare/v0.12.0...v0.13.0) (2026-12-18)


### Features

* **admin:** 从侧栏新建应用并在右侧显示告警和 Pod 状态 ([#77](https://github.com/36node/cyclops/issues/77)) ([dae4bbb](https://github.com/36node/cyclops/commit/dae4bbb4ab4f6ec2f35e5961d511903c156a2030))
* **admin:** 从侧栏直接登记集群并显示各集群的告警状态 ([#76](https://github.com/36node/cyclops/issues/76)) ([7bcf21a](https://github.com/36node/cyclops/commit/7bcf21a42f76b04249d4996c94747d864041f58a))
* **admin:** 将应用 Secrets 拆为独立标签页并移除旧凭证迁移流程 ([#79](https://github.com/36node/cyclops/issues/79)) ([bd81c15](https://github.com/36node/cyclops/commit/bd81c1533ed178ca7e6e075bd4666145a8a2a6cb))
* **admin:** 支持安全删除空集群并下线旧版应用管理 ([#78](https://github.com/36node/cyclops/issues/78)) ([e1e7208](https://github.com/36node/cyclops/commit/e1e720805c921e5ed2e91327bbb0762e9ee93b08))


### Bug Fixes

* **admin:** 将访问令牌移入账户菜单并对齐有效期选择框 ([#80](https://github.com/36node/cyclops/issues/80)) ([6c1c212](https://github.com/36node/cyclops/commit/6c1c212491835ee233532fb1bc0005814af7c9de))
* **admin:** 统一弹窗回车确认和 Esc 取消行为 ([#82](https://github.com/36node/cyclops/issues/82)) ([6383284](https://github.com/36node/cyclops/commit/638328421554017ad9a87c26e2e6892daea1a577))

## [0.12.0](https://github.com/36node/cyclops/compare/v0.11.0...v0.12.0) (2026-12-14)


### Code Refactoring

* **db:** retire legacy deployment schema ([#73](https://github.com/36node/cyclops/issues/73)) ([6f27d9d](https://github.com/36node/cyclops/commit/6f27d9d35aee057cd68764c23147825d6bae2f4c))
* retire legacy deploy Action and CLI commands ([#68](https://github.com/36node/cyclops/issues/68)) ([065abd9](https://github.com/36node/cyclops/commit/065abd9cfc1b12647665492b6ffc898f1b3834ff))
* retire legacy deployment app tokens ([#70](https://github.com/36node/cyclops/issues/70)) ([32959cf](https://github.com/36node/cyclops/commit/32959cf7445c4c630d892bf22d65ef8ce81096bc))
* retire unused legacy deploy HTTP routes ([#69](https://github.com/36node/cyclops/issues/69)) ([a48df3b](https://github.com/36node/cyclops/commit/a48df3b21eebba7581f1a02db913df452551bfd5))

## [0.11.0](https://github.com/36node/cyclops/compare/v0.10.0...v0.11.0) (2026-12-13)


### Features

* **action:** deploy declared Cyclops targets ([c4e089a](https://github.com/36node/cyclops/commit/c4e089a9eda9ee9bd7d86fda6e1a6f4826543317))

## [0.10.0](https://github.com/36node/cyclops/compare/v0.9.0...v0.10.0) (2026-12-12)


### Features

* **deploy:** authorize app deploys by token and namespace ([1aa73d3](https://github.com/36node/cyclops/commit/1aa73d3c986f14ffa0821967238d29892705c174))

## [0.9.0](https://github.com/36node/cyclops/compare/v0.8.0...v0.9.0) (2026-12-12)


### Features

* **deploy:** let Helm charts choose resource names ([3853e15](https://github.com/36node/cyclops/commit/3853e15fae20febbb28a895657d1cf07f51b0986))

## [0.8.0](https://github.com/36node/cyclops/compare/v0.7.0...v0.8.0) (2026-12-11)


### Features

* **deploy:** 实现 ADR-0014 应用清理与账号仓库凭证 ([#55](https://github.com/36node/cyclops/issues/55)) ([96bca39](https://github.com/36node/cyclops/commit/96bca39b3bf388dae65e5d850f5fe0093fcc821c))


### Bug Fixes

* **admin:** restore compact management tables and collapse services ([#59](https://github.com/36node/cyclops/issues/59)) ([410b505](https://github.com/36node/cyclops/commit/410b5057ac1c4bb20daecc771e63f11c90133fa8))
* **deploy:** 修复 UAT 状态恢复、凭证说明和 agent 版本上报 ([#57](https://github.com/36node/cyclops/issues/57)) ([6a759cb](https://github.com/36node/cyclops/commit/6a759cb08c1670283d1175ae4b08513b7bbe5769))

## [0.7.0](https://github.com/36node/cyclops/compare/v0.6.1...v0.7.0) (2026-12-10)


### Features

* **cli:** 个人令牌也能用 cyclops secret 管理 Secret ([#53](https://github.com/36node/cyclops/issues/53)) ([efdd9d0](https://github.com/36node/cyclops/commit/efdd9d0c43f016d4691a5f760925814ba98bf0bf))

## [0.6.1](https://github.com/36node/cyclops/compare/v0.6.0...v0.6.1) (2026-12-10)


### Bug Fixes

* **agent:** 命名空间级 Secret 按 agent 区分归属 ([#51](https://github.com/36node/cyclops/issues/51)) ([1b37760](https://github.com/36node/cyclops/commit/1b377607e22bfe2e8d959f6fa6bb0485d2192f82))
* **deploy:** 失败的部署不再永远占着部署目标 ([#50](https://github.com/36node/cyclops/issues/50)) ([398ee75](https://github.com/36node/cyclops/commit/398ee752ce35370dc6cac2bf17e47c611af191eb))

## [0.6.0](https://github.com/36node/cyclops/compare/v0.5.0...v0.6.0) (2026-12-10)


### Features

* **deploy:** 命名空间不分类型，管理员能用全部命名空间 ([#47](https://github.com/36node/cyclops/issues/47)) ([3c25a59](https://github.com/36node/cyclops/commit/3c25a5994a3a5fd5f74fbac6af89cc37d41727b6))

## [0.5.0](https://github.com/36node/cyclops/compare/v0.4.0...v0.5.0) (2026-12-10)


### Features

* **helm:** merge the agent into the cyclops chart behind its own switch ([e1be20b](https://github.com/36node/cyclops/commit/e1be20bf008ed09b618fd78b710fae802387aeea))
* **helm:** 控制端和 agent 合成一个 chart，各自开关 ([bbe2e8e](https://github.com/36node/cyclops/commit/bbe2e8e29d21e8773c93a07e7cfd319539512eea))

## [0.4.0](https://github.com/36node/cyclops/compare/v0.3.0...v0.4.0) (2026-12-09)


### Features

* **admin:** 模板的文案和有模板时的删除提示 ([8996d1b](https://github.com/36node/cyclops/commit/8996d1b6fbc3b1a221aa91fa8bce40d35cd8d137))
* 按模式登记命名空间，每个 PR 部署到自己的命名空间 ([b220b4c](https://github.com/36node/cyclops/commit/b220b4cfbce9e96c859f470fa862aa1ae940211c))


### Bug Fixes

* **admin:** 访问令牌页和接入文档的 action 示例改用 [@v0](https://github.com/v0) ([96ffb50](https://github.com/36node/cyclops/commit/96ffb5081d4472fb0b7a67761988ca9b809ad266))
* **ci:** 迁移检查按仓库里已有的 migration 计算期望值 ([032d357](https://github.com/36node/cyclops/commit/032d357fb5a8bf9367fb00df4d292621dda45fbb))

## 0.3.0 (2026-12-09)


### Features

* **admin:** deploy versioned database migrations with configurable Helm mode ([04b6a39](https://github.com/36node/cyclops/commit/04b6a39dafa83ca9ee5cf5924b6dcfd70794f80d))
* **admin:** integrate Stargate 0.3.0 while preserving local auth ([5ffd8e8](https://github.com/36node/cyclops/commit/5ffd8e8289640ed4dd6a53a97674f81bb4c90050))
* **admin:** rename the ops role to admin and enforce it on cluster pages ([ab1f72e](https://github.com/36node/cyclops/commit/ab1f72e7a4daf9107e7bf36c834c7f60ac067910))
* **admin:** ship prisma in the admin image and drop the db image ([179e51a](https://github.com/36node/cyclops/commit/179e51a6ae5f6a73c85a0c82a0d5e519908db2ef))
* **admin:** sign MQTT JWTs and let agents exchange credentials for them ([ebd2d14](https://github.com/36node/cyclops/commit/ebd2d14dcc5bfb2f64052acc67be6a33e586d7d1))
* **admin:** support resizing the navigation sidebar ([445ce54](https://github.com/36node/cyclops/commit/445ce54c67d7020aaeb0e0b3aca25248a4e11a2c))
* **admin:** 接入 Stargate 0.3.0，保留本地认证 ([1a14ac6](https://github.com/36node/cyclops/commit/1a14ac6a74ef00bab99099fc994b3da2d3d7aea7))
* **admin:** 支持拖拽调整导航侧栏宽度 ([4be0037](https://github.com/36node/cyclops/commit/4be00374f33e31d9a7d1ce8bb15d42d9cfaf8cf3))
* **admin:** 支持版本化数据库迁移与 Helm 迁移模式配置 ([9c0565e](https://github.com/36node/cyclops/commit/9c0565e5807655dadf1bc7ba9cd8314384980d5f))
* **admin:** 版本只和同组的比新旧，构建版本不参与比较 ([3e831f9](https://github.com/36node/cyclops/commit/3e831f99cc28abfd855445ccb0e03472e7cb3945))
* **admin:** 版本只和同组的比新旧，构建版本不参与比较 ([a98dd95](https://github.com/36node/cyclops/commit/a98dd9558c76ac6b72d3b43b295da1ff94bb1f4b))
* **agent:** connect to MQTT with exchanged JWTs ([d87cd5e](https://github.com/36node/cyclops/commit/d87cd5e2fbe6660291fb4a6842a059f2f158ca74))
* **agent:** publish the agent image and chart to Docker Hub ([9e61dfd](https://github.com/36node/cyclops/commit/9e61dfd3aa84521237e451fe60ba630a2905ae2f))
* **agent:** report only the releases this agent deployed ([5737816](https://github.com/36node/cyclops/commit/5737816113bfb8f839aacbd9741e583d5a69439a))
* **cli:** publish the CLI to npm as @36node/cyclops-cli ([7a6c85d](https://github.com/36node/cyclops/commit/7a6c85d034732a8990d0a6f0adba0e42584069e9))
* **gateway:** label the gateway image for Docker Hub ([ffca05f](https://github.com/36node/cyclops/commit/ffca05fa9966fe77ccd36317f9629e88ed05c24b))
* **gateway:** verify agent credentials at the new endpoint ([45c6bf3](https://github.com/36node/cyclops/commit/45c6bf399d6ee6a4d96121da69eae53afda56ab3))
* **helm:** use an external service once its externalUrl is set ([13579c4](https://github.com/36node/cyclops/commit/13579c455001e50d31f1e63024dd50922d6da400))
* move MQTT auth to JWT, share local infra, and enforce the admin role ([3233731](https://github.com/36node/cyclops/commit/32337315919a037c95ccd9ab579d6b031f9570da))


### Bug Fixes

* **admin:** baseline push-era databases on deploy and keep db push for PR previews ([4c9a33a](https://github.com/36node/cyclops/commit/4c9a33a98453634dbd2cff0500fd10fa5ced2404))
* **admin:** keep admin-only pages from leaking to normal accounts ([7391118](https://github.com/36node/cyclops/commit/739111882b7569c790c4dd79d4d78c2cc1c89ec2))
* **admin:** keep long service versions inside their column ([4879b54](https://github.com/36node/cyclops/commit/4879b541f5b2fb5817052eb767cad2e95d32bccf))
* **admin:** 部署时自动 baseline 旧库，PR 预览继续用 db push ([a781e02](https://github.com/36node/cyclops/commit/a781e0211ab40c0788b148c566b96d26f363fc17))
* **deploy:** check namespace access in actions shared with the apps pages ([903652d](https://github.com/36node/cyclops/commit/903652de8d877f0753971d560083258f6be265fb))
* **deploy:** check namespace access in actions shared with the apps pages ([47e05b9](https://github.com/36node/cyclops/commit/47e05b94469f93df819a7a3f006abc6f9f2a35a1))


### Performance

* **admin:** run on Alpine's own Node and keep only the musl build of sharp ([4852623](https://github.com/36node/cyclops/commit/48526230b4c0592110f417d407931aec4948e40a))
* **admin:** ship the login background as avif and drop sharp from the image ([28d408e](https://github.com/36node/cyclops/commit/28d408ec3e00415487d34c2a843cbad350524b7a))
* **admin:** sync the schema with the schema engine instead of the Prisma CLI ([dd1e9b7](https://github.com/36node/cyclops/commit/dd1e9b7df5bb7450cf16ac6cb136a54bc5c1e4a5))
* **agent,gateway:** run on Alpine's own Node instead of the node image ([592733f](https://github.com/36node/cyclops/commit/592733fd15d18474238cbf67aa59ed1d0b7bbd09))


### Miscellaneous

* **release:** unify Cyclops versions at 0.3.0 ([6b8e5f2](https://github.com/36node/cyclops/commit/6b8e5f2bbc58f1396cc58b5b8ce1853f095f8d6e))
