# sample-app-cluster

runner 部署功能的样例目标：用 Ansible 调用 kubectl 和 Helm，把 `charts/sample-app` 部署到目标集群。它是测试用的部署目标，不属于 cyclops 运行时，cyclops 的代码也不依赖它。

## 规则

- 语言是 Python + Ansible + Helm，没有 package.json，pnpm、turbo、dependency-cruiser 都不管它；不要在这里加 Node 代码。
- 构建产物是 `cluster` 镜像：`docker buildx bake cluster`（context 是本目录）。改了 Dockerfile、playbooks、roles、charts、inventories 等，镜像指纹会变（输入清单见 `tools/ci/docker-image-fingerprint.sh`）。
- 单独发版：release-please 组件名 `cluster`，tag 形如 `cluster-v1.0.0`。提交信息里的 `feat`/`fix` 会触发它发版。
- 不要提交 kubeconfig、`.vault_pass`、证书和明文 secrets（见本目录 `.gitignore`）；vault 密码用 `.vault_pass.example` 复制后本地填写。
- 本地运行和 kubeconfig 准备步骤见 [README.md](README.md)。
