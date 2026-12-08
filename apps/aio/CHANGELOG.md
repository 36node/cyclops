# Changelog

## [2.0.0](https://github.com/36node/cyclops/compare/aio-v1.1.0...aio-v2.0.0) (2026-12-08)


### ⚠ BREAKING CHANGES

* /api/hooks/*, /api/settings/applications/* and the application pages are gone; deployments need an EMQX broker and an agent in each target environment.

### Features

* **admin:** remove the image push task, the runner and the Harbor settings ([280a909](https://github.com/36node/cyclops/commit/280a909f308187d70c0ff9aa7e4012f3c31d9879))
* apps created in the UI as a chart in a namespace ([7128d95](https://github.com/36node/cyclops/commit/7128d95c3a3289499d90f5fb67655e09b775aff8))
* declarative deploy through cluster agents ([b1316c9](https://github.com/36node/cyclops/commit/b1316c92efcca6fd36a309185b73f39ea6b37252))


### Code Refactoring

* remove the runner playbook deploy chain ([0f0b625](https://github.com/36node/cyclops/commit/0f0b6257c7d64efb9da12a5e0d71a269c3b1deb5))

## [1.1.0](https://github.com/haivivi/cyclops/compare/aio-v1.0.0...aio-v1.1.0) (2026-10-13)


### Features

* aio ([#90](https://github.com/haivivi/cyclops/issues/90)) ([99a8d1f](https://github.com/haivivi/cyclops/commit/99a8d1ffbee98d83b54c2dc73299ca704815c96a))
