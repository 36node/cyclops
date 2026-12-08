# Changelog

## [0.2.0](https://github.com/36node/cyclops/compare/agent-v0.1.0...agent-v0.2.0) (2026-12-08)


### Features

* **agent:** add environment agent with helm and compose executors ([9681927](https://github.com/36node/cyclops/commit/96819270d7a3e76f666020da31e6e6ee617e3a92))
* **agent:** chart value for extra protected namespaces ([9575054](https://github.com/36node/cyclops/commit/957505461bdbb57fea541177d83e2e8e73f8e852))
* **agent:** check charts before deploy and read chart default values ([b703cf7](https://github.com/36node/cyclops/commit/b703cf7073525bafb30a986cceaa8bef9cedded9))
* **agent:** let the chart mount registry credentials for pulling charts ([e9e817a](https://github.com/36node/cyclops/commit/e9e817a913f1fdb31f8d77503223b8c6b3a9a304))
* **agent:** list chart versions straight from the registry ([9ac8e52](https://github.com/36node/cyclops/commit/9ac8e526f43f3d601fdba3702f07456e6406f2a9))
* **agent:** merge multi-instance logs by time ([b24124a](https://github.com/36node/cyclops/commit/b24124ad539ac7919de7449d4264367e3d5cf37f))
* **agent:** registry credentials also pull images via the default service account ([b50a0b3](https://github.com/36node/cyclops/commit/b50a0b3f748ff10369d13f83517460c7a1a00f8c))
* **agent:** report instances and add logs, describe, restart, scale, suspend ([4a8b53d](https://github.com/36node/cyclops/commit/4a8b53de3721ad32eb3e6fbb8794649fec645faf))
* **agent:** shared secrets and registry credentials per namespace ([3d72c64](https://github.com/36node/cyclops/commit/3d72c64a176abe75c394791452ca34b09240e78e))
* app secrets that stay in the target cluster ([3e4db36](https://github.com/36node/cyclops/commit/3e4db364d178fcb500b57870d930c68743e89a6a))
* apps created in the UI as a chart in a namespace ([7128d95](https://github.com/36node/cyclops/commit/7128d95c3a3289499d90f5fb67655e09b775aff8))
* declarative deploy through cluster agents ([b1316c9](https://github.com/36node/cyclops/commit/b1316c92efcca6fd36a309185b73f39ea6b37252))
* **deploy:** per-environment MQTT credentials, ACL and app tokens ([fd4dfbb](https://github.com/36node/cyclops/commit/fd4dfbb0aead387bbfdca2971d43316a7f25e99e))
* observability data channel from environments to central Prometheus / Loki ([1ece103](https://github.com/36node/cyclops/commit/1ece10348cd5d5b78f6abd37d6e5d4b7e36d1aa8))


### Bug Fixes

* **agent:** number log lines so cyclops stores every line ([3d99a32](https://github.com/36node/cyclops/commit/3d99a3202dd2949b05cdd6275c1330648f998b88))
* **agent:** refuse to take over releases cyclops did not deploy ([b632678](https://github.com/36node/cyclops/commit/b632678a51496a913b6c7c1a68211b9f5476fc5c))
* **deploy:** agents push target state instead of cyclops polling them ([9271abb](https://github.com/36node/cyclops/commit/9271abb5efb0f2f041cdeddb5349edf3e8cf0d72))
* **deploy:** secrets before first deploy and chart defaults for pre-release charts ([13c5c1c](https://github.com/36node/cyclops/commit/13c5c1c1af9777abbcd0aa8413d43ea30b11bcbb))
* keep the chosen version on namespace switch, tell loading from unreadable ([76b3770](https://github.com/36node/cyclops/commit/76b37704415996f13892b4b9c793cad67fd83048))
