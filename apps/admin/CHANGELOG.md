# Changelog

## [2.0.1](https://github.com/36node/cyclops/compare/admin-v2.0.0...admin-v2.0.1) (2026-12-08)


### Bug Fixes

* **admin:** point the tokens page at the root deploy action ([5860352](https://github.com/36node/cyclops/commit/586035236d15929119bdf353c876a2e9e338a5c3))

## [2.0.0](https://github.com/36node/cyclops/compare/admin-v1.2.0...admin-v2.0.0) (2026-12-08)


### ⚠ BREAKING CHANGES

* /api/hooks/*, /api/settings/applications/* and the application pages are gone; deployments need an EMQX broker and an agent in each target environment.

### Features

* **admin:** add deploy pages for environments and app deployments ([8a7d6ea](https://github.com/36node/cyclops/commit/8a7d6ea2ebbeae872558c409335b1b6933073bcd))
* **admin:** app detail page with services, instances, logs and variables ([04b6d07](https://github.com/36node/cyclops/commit/04b6d074ca17b4a63d789326d70260bbc4abefab))
* **admin:** app management, cluster pages and role-based menu ([5695129](https://github.com/36node/cyclops/commit/5695129e6f70f556d9b94e92c7b079b8d325b0f1))
* **admin:** bring the apps, cluster and secrets pages in line with the design ([9fd36f9](https://github.com/36node/cyclops/commit/9fd36f9799df2533b5ef8315923a77163255ca7e))
* **admin:** credentials and Secrets page per cluster and namespace ([9d0b6f8](https://github.com/36node/cyclops/commit/9d0b6f81cc75b3a8d5515534a5179036856dc2ec))
* **admin:** keep realtime logs scrolled to the newest line ([aaffa9c](https://github.com/36node/cyclops/commit/aaffa9c5ea168e1355e1f04de58732063876cc9d))
* **admin:** let CI create and deploy apps by name with personal tokens ([df3c8dd](https://github.com/36node/cyclops/commit/df3c8dd5c6f3144ad34b4aa636981ea232669971))
* **admin:** limit app tokens to the clusters they may deploy to ([f84111d](https://github.com/36node/cyclops/commit/f84111dafbae1956c31643d9a5b3fb9a9d76a0a6))
* **admin:** monitoring and app list by cluster ([af491ad](https://github.com/36node/cyclops/commit/af491adabecaefaaeee86215f44f6dee2e8e2b8e))
* **admin:** pick a service or an instance from one log filter ([a39af17](https://github.com/36node/cyclops/commit/a39af17b6063187f9236e40f28596992704d62e1))
* **admin:** query an app's saved logs from Loki in the logs tab ([7173fdf](https://github.com/36node/cyclops/commit/7173fdfbc440162b5e9c5dc5ec4b17be834c254a))
* **admin:** remove the image push task, the runner and the Harbor settings ([280a909](https://github.com/36node/cyclops/commit/280a909f308187d70c0ff9aa7e4012f3c31d9879))
* **admin:** remove the registry page, load chart versions in the browser ([eba42ee](https://github.com/36node/cyclops/commit/eba42ee4c383d0b4f125264c8e3bf08cf52aff5b))
* **admin:** remove the tools / message stream module ([0a0e1fa](https://github.com/36node/cyclops/commit/0a0e1fa46e695f5de1fa3fa9f95e581ee153d7fb))
* **admin:** rework the logs toolbar around a settings menu ([42c7f8a](https://github.com/36node/cyclops/commit/42c7f8a7974ae492b8b9e8a6ae93e6a144e6c568))
* **agent:** list chart versions straight from the registry ([9ac8e52](https://github.com/36node/cyclops/commit/9ac8e526f43f3d601fdba3702f07456e6406f2a9))
* **agent:** registry credentials also pull images via the default service account ([b50a0b3](https://github.com/36node/cyclops/commit/b50a0b3f748ff10369d13f83517460c7a1a00f8c))
* app secrets that stay in the target cluster ([3e4db36](https://github.com/36node/cyclops/commit/3e4db364d178fcb500b57870d930c68743e89a6a))
* apps created in the UI as a chart in a namespace ([7128d95](https://github.com/36node/cyclops/commit/7128d95c3a3289499d90f5fb67655e09b775aff8))
* declarative deploy through cluster agents ([b1316c9](https://github.com/36node/cyclops/commit/b1316c92efcca6fd36a309185b73f39ea6b37252))
* **deploy:** per-environment MQTT credentials, ACL and app tokens ([fd4dfbb](https://github.com/36node/cyclops/commit/fd4dfbb0aead387bbfdca2971d43316a7f25e99e))
* **deploy:** release and deploy apps declared in .cyclops via agents ([b3e4d9f](https://github.com/36node/cyclops/commit/b3e4d9f602af4e8b23bdb298d90a0349ce10b64a))
* **deploy:** variable overrides, service actions, logs and rollback ([7918ec9](https://github.com/36node/cyclops/commit/7918ec9c64daf2ffb061224bf8fe57e94c3c1637))
* let CI create and deploy apps by name with personal tokens ([cbb08fa](https://github.com/36node/cyclops/commit/cbb08fa4c045472ae4b311d38b2ba5e015015d50))


### Bug Fixes

* **admin:** cluster cards count alert instances, same as the alerts table ([79b4092](https://github.com/36node/cyclops/commit/79b409221862fabae1bad571cbb6bbc5a8d773f9))
* **admin:** cluster headline counts the alerts it lists; unique keys for alert rule rows ([ef1c459](https://github.com/36node/cyclops/commit/ef1c459ea36021235e3828ab3f75a6c57c1a14d2))
* **admin:** confirm before restart and keep the values box at a fixed height ([fa43c61](https://github.com/36node/cyclops/commit/fa43c610b66f98b0cd58917dc12b8e9cfe6eb32e))
* **admin:** delete an app's releases and operation records with it ([863ad86](https://github.com/36node/cyclops/commit/863ad86455fccc40a5a97612f67df55aea3576d1))
* **admin:** do not carry a listed chart version over to another chart ([4d0d807](https://github.com/36node/cyclops/commit/4d0d80755047292ef8a1623b79940adcd8fc4f3d))
* **admin:** do not stack realtime log requests while one is pending ([cf37adb](https://github.com/36node/cyclops/commit/cf37adb404ef70441324e0c3794a5a6459bbb7ba))
* **admin:** generate the login password key per install ([9f81759](https://github.com/36node/cyclops/commit/9f81759e93f137b29057c522a4e91310aa5adc1e))
* **admin:** keep the line count menu beside the download button ([ff7588a](https://github.com/36node/cyclops/commit/ff7588a9f35197602541e78c8dc996ef163fa3c3))
* **admin:** keep the log coverage notice and paging correct at the edges ([c58ad02](https://github.com/36node/cyclops/commit/c58ad027a967aed12d29322c41e774ef5bcab896))
* **admin:** keep typed chart version on create and count only services ([4d4d0f5](https://github.com/36node/cyclops/commit/4d4d0f5a5e507d62a329a39be4fba82f402a893b))
* **admin:** list only registered clusters ([ff56527](https://github.com/36node/cyclops/commit/ff56527294e8cc11210b464cb952209ef27d8029))
* **admin:** secrets page follows the live agent state and ignores stale loads ([2632187](https://github.com/36node/cyclops/commit/263218752d270896633bb488a55985d8148d7697))
* **admin:** truncate long chart versions and search apps by repository ([8564079](https://github.com/36node/cyclops/commit/8564079f844b70a153cd2aa8b3f4feb429feb1d6))
* confirm before deleting secrets and refuse them on agents without a key ([8a39266](https://github.com/36node/cyclops/commit/8a392664b2393f66a9a2009a20728f4e50ff932f))
* **deploy:** agents push target state instead of cyclops polling them ([9271abb](https://github.com/36node/cyclops/commit/9271abb5efb0f2f041cdeddb5349edf3e8cf0d72))
* **deploy:** keep chart secrets on uninstall, fail fast without broker ([c2006e0](https://github.com/36node/cyclops/commit/c2006e00af052561237879de4903c5628fee8bd4))
* **deploy:** uninstall from the last deployment, protect targets across apps ([b35ccdc](https://github.com/36node/cyclops/commit/b35ccdc4bf80f0bec0cfafa77e3d5f4e8e5ced80))
* keep the chosen version on namespace switch, tell loading from unreadable ([76b3770](https://github.com/36node/cyclops/commit/76b37704415996f13892b4b9c793cad67fd83048))


### Code Refactoring

* remove the runner playbook deploy chain ([0f0b625](https://github.com/36node/cyclops/commit/0f0b6257c7d64efb9da12a5e0d71a269c3b1deb5))

## [1.2.0](https://github.com/haivivi/cyclops/compare/admin-v1.1.0...admin-v1.2.0) (2026-10-15)


### Features

* playbook tag ([6aec754](https://github.com/haivivi/cyclops/commit/6aec75467ab012e12e15de4e9b4449a50eb7c310))

## [1.1.0](https://github.com/haivivi/cyclops/compare/admin-v1.0.0...admin-v1.1.0) (2026-10-13)


### Features

* add application operation logs ([#101](https://github.com/haivivi/cyclops/issues/101)) ([e532576](https://github.com/haivivi/cyclops/commit/e5325767cf4306462db875cbdf5efb1af045cb6a))
* Add CI runner application config API ([#89](https://github.com/haivivi/cyclops/issues/89)) ([2048cc9](https://github.com/haivivi/cyclops/commit/2048cc92ebba74fa2ac59f7cb5072afc75de8a4c))
* add db-backed application config management ([#88](https://github.com/haivivi/cyclops/issues/88)) ([d723523](https://github.com/haivivi/cyclops/commit/d723523f31860e837e53677df1f14dd0d3ac0876))
* add local auth mode ([#86](https://github.com/haivivi/cyclops/issues/86)) ([bcbcf61](https://github.com/haivivi/cyclops/commit/bcbcf617b3f5e02ed8775fb3b2a9e9bc3b619ae2))
* add service detail logs ([#102](https://github.com/haivivi/cyclops/issues/102)) ([9ba93f4](https://github.com/haivivi/cyclops/commit/9ba93f4ee590afcf1318387d7ccfa3e6835d0683))
* aio ([#90](https://github.com/haivivi/cyclops/issues/90)) ([99a8d1f](https://github.com/haivivi/cyclops/commit/99a8d1ffbee98d83b54c2dc73299ca704815c96a))
* project readonly ([#85](https://github.com/haivivi/cyclops/issues/85)) ([5d5dc5e](https://github.com/haivivi/cyclops/commit/5d5dc5ea210600c90d40b0185c3f664375b99854))
* push image log ([#97](https://github.com/haivivi/cyclops/issues/97)) ([4a5727f](https://github.com/haivivi/cyclops/commit/4a5727f2148cd8e2bd471b4b60a8d8dba68fb8e2))
* unify ui ([#103](https://github.com/haivivi/cyclops/issues/103)) ([ac2347b](https://github.com/haivivi/cyclops/commit/ac2347b1ee569d2b1b33a17697ad5d07af0a847a))
* uninstall webhook ([#93](https://github.com/haivivi/cyclops/issues/93)) ([3c64a86](https://github.com/haivivi/cyclops/commit/3c64a8616709e4fbdddd0c661bcd1866fdb0fe38))

## [1.0.0](https://github.com/haivivi/cyclops/compare/admin-v0.1.0...admin-v1.0.0) (2026-06-25)


### ⚠ BREAKING CHANGES

* Cyclops components now start the v1 release stream.

### Features

* adapt for cyclops ([23b2243](https://github.com/haivivi/cyclops/commit/23b224324429e3876f00285ab3c409cf9740d211))
* add application service controls ([#44](https://github.com/haivivi/cyclops/issues/44)) ([0c9b3da](https://github.com/haivivi/cyclops/commit/0c9b3da414c2fb2b54f2a4f185869f741afac99b))
* add envFrom display and replace pagination with scrolling in deploy details ([#80](https://github.com/haivivi/cyclops/issues/80)) ([a28b7cd](https://github.com/haivivi/cyclops/commit/a28b7cdf17d4472c08677f56c5cc8bdf03a14609))
* alert detail page ([#56](https://github.com/haivivi/cyclops/issues/56)) ([00441ac](https://github.com/haivivi/cyclops/commit/00441acf2431cc6c00d7312b60b56606b83e79de))
* application list ([#39](https://github.com/haivivi/cyclops/issues/39)) ([8648cb7](https://github.com/haivivi/cyclops/commit/8648cb7252b962871a542c837fe30d3d09337a04))
* application setting ([#58](https://github.com/haivivi/cyclops/issues/58)) ([a1fb9ee](https://github.com/haivivi/cyclops/commit/a1fb9ee95e18ba6b698ab055131104ca9e6d5d53))
* **application:** add deploy logs viewer (ticket-40) ([#62](https://github.com/haivivi/cyclops/issues/62)) ([35a30b4](https://github.com/haivivi/cyclops/commit/35a30b4528843eb9efe6afe1d67df0d344ed3721))
* **application:** add web-hook integration for external CI/CD triggers ([#61](https://github.com/haivivi/cyclops/issues/61)) ([53ae847](https://github.com/haivivi/cyclops/commit/53ae8471d20636f26934ce94519211a3c3e68fe2))
* extend app config ([fee185a](https://github.com/haivivi/cyclops/commit/fee185a6d4e8e9fa4106b7285e7aba75928aef96))
* external helm chart ([#81](https://github.com/haivivi/cyclops/issues/81)) ([f75a221](https://github.com/haivivi/cyclops/commit/f75a2218c54640809fd04bb01dfe2b44be6cf4f3))
* health check ([#42](https://github.com/haivivi/cyclops/issues/42)) ([a943d53](https://github.com/haivivi/cyclops/commit/a943d531fe319c503027beddc486a5ff1de1c7ea))
* message stream page ([#64](https://github.com/haivivi/cyclops/issues/64)) ([64d739e](https://github.com/haivivi/cyclops/commit/64d739e324ea93212b9ac85fe9f4c053c626dc9f))
* **monitoring:** add alerts page ([#28](https://github.com/haivivi/cyclops/issues/28)) ([f3f97f7](https://github.com/haivivi/cyclops/commit/f3f97f72d6484c1e0806a66dcef8a2a1cde8dc08))
* **monitoring:** add cluster node monitoring page ([#24](https://github.com/haivivi/cyclops/issues/24)) ([ea9a3f8](https://github.com/haivivi/cyclops/commit/ea9a3f89fe98c8da952cc3fbce8d4b4e9b0da7c6))
* **monitoring:** add glance overview page with cluster summary cards ([#34](https://github.com/haivivi/cyclops/issues/34)) ([8788dcb](https://github.com/haivivi/cyclops/commit/8788dcb036068637b58dd2e56103cce65c4708af))
* **monitoring:** add storage node monitoring page ([#31](https://github.com/haivivi/cyclops/issues/31)) ([2071597](https://github.com/haivivi/cyclops/commit/2071597ddcad15fc4408fc83947b4f1cc91b8bcd))
* protect server actions with harbor projects allow list ([#78](https://github.com/haivivi/cyclops/issues/78)) ([ddaa7a0](https://github.com/haivivi/cyclops/commit/ddaa7a04d82bebc522e87c98acb491381e6c6e64))
* release version 1 ([3c2d001](https://github.com/haivivi/cyclops/commit/3c2d00120cb1b1106bc528386f2143d90b65adc5))
* **resources:** add container project page ([#26](https://github.com/haivivi/cyclops/issues/26)) ([0289c87](https://github.com/haivivi/cyclops/commit/0289c8713ba999c1da6bc8c02d651d7a2bd18c00))
* sign in and sign out ([#22](https://github.com/haivivi/cyclops/issues/22)) ([626ef62](https://github.com/haivivi/cyclops/commit/626ef6212afe3923dfe71144d03d0b2186c88248))
* sort alert rules by status priority and severity ([#52](https://github.com/haivivi/cyclops/issues/52)) ([6a1deb7](https://github.com/haivivi/cyclops/commit/6a1deb756f8063b760285cd43bf7a1302fdebe36))
* unify cluster env ([#79](https://github.com/haivivi/cyclops/issues/79)) ([145205d](https://github.com/haivivi/cyclops/commit/145205d52d4a2b9c44832edebbdb129aaaa440da))
* **应用:** 卸载应用 ([#54](https://github.com/haivivi/cyclops/issues/54)) ([1894732](https://github.com/haivivi/cyclops/commit/1894732522e0c8f34d548e004479de8fd7741435))
* **应用:** 实例详情页（部署 + 日志 tab） ([#41](https://github.com/haivivi/cyclops/issues/41)) ([aac6da4](https://github.com/haivivi/cyclops/commit/aac6da46c11e5e9bf381fbc842bb4a97bce6102a))
* **应用:** 部署应用与重新部署 ([#51](https://github.com/haivivi/cyclops/issues/51)) ([600de50](https://github.com/haivivi/cyclops/commit/600de504fd5f3900ff9194c933744e191bcfdc96))
* 推送镜像 ([#48](https://github.com/haivivi/cyclops/issues/48)) ([e0cf2c2](https://github.com/haivivi/cyclops/commit/e0cf2c2ce9250fcaf40f77104256b85d6b6c2265))
* 消息流消息详情列表页 ([#66](https://github.com/haivivi/cyclops/issues/66)) ([4d29f63](https://github.com/haivivi/cyclops/commit/4d29f6368298ac59b18803d00931c2407a0dbc68))
* **资源:** 仓库页&历史镜像页 ([#36](https://github.com/haivivi/cyclops/issues/36)) ([7a7ba29](https://github.com/haivivi/cyclops/commit/7a7ba297f73d4a99d1caba80059903e69bde75aa))
* **资源:** 删除历史镜像 ([#38](https://github.com/haivivi/cyclops/issues/38)) ([ccbcbeb](https://github.com/haivivi/cyclops/commit/ccbcbeb6bf9d077845a23507568eb7693a5a97c3))


### Bug Fixes

* deployment config ([#60](https://github.com/haivivi/cyclops/issues/60)) ([6f2be4b](https://github.com/haivivi/cyclops/commit/6f2be4b0542db178978541d9ecc00ac2f75bbfb8))
* update sidebar icons and colors ([#20](https://github.com/haivivi/cyclops/issues/20)) ([f61cd2f](https://github.com/haivivi/cyclops/commit/f61cd2f367125a484c4afd4b5f3cd5c2f85ba560))
* 修复构建问题并添加初始化文档 ([#11](https://github.com/haivivi/cyclops/issues/11)) ([ddcd7bd](https://github.com/haivivi/cyclops/commit/ddcd7bd5ccc8f641a327892c79f13c837a3265be))
