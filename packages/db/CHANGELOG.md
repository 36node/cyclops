# Changelog

## [2.0.0](https://github.com/36node/cyclops/compare/db-v1.1.0...db-v2.0.0) (2026-12-08)


### ⚠ BREAKING CHANGES

* **db:** the Application and ApplicationHook tables are removed from the schema.

### Features

* **admin:** limit app tokens to the clusters they may deploy to ([f84111d](https://github.com/36node/cyclops/commit/f84111dafbae1956c31643d9a5b3fb9a9d76a0a6))
* **agent:** add environment agent with helm and compose executors ([9681927](https://github.com/36node/cyclops/commit/96819270d7a3e76f666020da31e6e6ee617e3a92))
* **agent:** check charts before deploy and read chart default values ([b703cf7](https://github.com/36node/cyclops/commit/b703cf7073525bafb30a986cceaa8bef9cedded9))
* app secrets that stay in the target cluster ([3e4db36](https://github.com/36node/cyclops/commit/3e4db364d178fcb500b57870d930c68743e89a6a))
* apps created in the UI as a chart in a namespace ([7128d95](https://github.com/36node/cyclops/commit/7128d95c3a3289499d90f5fb67655e09b775aff8))
* **db:** add user tokens and CI fields to apps ([d61ddac](https://github.com/36node/cyclops/commit/d61ddac0fa841c1f0bd1109e7bf7d6c5d49557d5))
* **db:** drop the Task and TaskLog tables ([6371dcb](https://github.com/36node/cyclops/commit/6371dcbfcf15cbf3f824ac20398cd368fccb62e4))
* **db:** drop the unused Application and ApplicationHook tables ([2a7535a](https://github.com/36node/cyclops/commit/2a7535aab20f48e6d1f72afbd2ae9cf3f04e30ae))
* declarative deploy through cluster agents ([b1316c9](https://github.com/36node/cyclops/commit/b1316c92efcca6fd36a309185b73f39ea6b37252))
* **deploy:** per-environment MQTT credentials, ACL and app tokens ([fd4dfbb](https://github.com/36node/cyclops/commit/fd4dfbb0aead387bbfdca2971d43316a7f25e99e))
* **deploy:** variable overrides, service actions, logs and rollback ([7918ec9](https://github.com/36node/cyclops/commit/7918ec9c64daf2ffb061224bf8fe57e94c3c1637))
* let CI create and deploy apps by name with personal tokens ([cbb08fa](https://github.com/36node/cyclops/commit/cbb08fa4c045472ae4b311d38b2ba5e015015d50))


### Bug Fixes

* **deploy:** agents push target state instead of cyclops polling them ([9271abb](https://github.com/36node/cyclops/commit/9271abb5efb0f2f041cdeddb5349edf3e8cf0d72))

## [1.1.0](https://github.com/haivivi/cyclops/compare/db-v1.0.0...db-v1.1.0) (2026-10-13)


### Features

* add db-backed application config management ([#88](https://github.com/haivivi/cyclops/issues/88)) ([d723523](https://github.com/haivivi/cyclops/commit/d723523f31860e837e53677df1f14dd0d3ac0876))
* encrypt webhook tokens ([#99](https://github.com/haivivi/cyclops/issues/99)) ([0e1194f](https://github.com/haivivi/cyclops/commit/0e1194f6ed918090504fb61c3bd821e7d59c0efa))

## 1.0.0 (2026-06-25)


### ⚠ BREAKING CHANGES

* Cyclops components now start the v1 release stream.

### Features

* adapt for cyclops ([23b2243](https://github.com/haivivi/cyclops/commit/23b224324429e3876f00285ab3c409cf9740d211))
* **application:** add web-hook integration for external CI/CD triggers ([#61](https://github.com/haivivi/cyclops/issues/61)) ([53ae847](https://github.com/haivivi/cyclops/commit/53ae8471d20636f26934ce94519211a3c3e68fe2))
* db studio auth ([#67](https://github.com/haivivi/cyclops/issues/67)) ([bfcbbda](https://github.com/haivivi/cyclops/commit/bfcbbda6c3c80402fd70ae711391fe4f633efdda))
* health check ([#42](https://github.com/haivivi/cyclops/issues/42)) ([a943d53](https://github.com/haivivi/cyclops/commit/a943d531fe319c503027beddc486a5ff1de1c7ea))
* release version 1 ([3c2d001](https://github.com/haivivi/cyclops/commit/3c2d00120cb1b1106bc528386f2143d90b65adc5))


### Bug Fixes

* ci ([24bc0f8](https://github.com/haivivi/cyclops/commit/24bc0f83fdb8e6448dc429a24af3195179df1a55))
