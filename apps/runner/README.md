# Cyclops Runner

Runner consumes BullMQ tasks and executes long-running operations such as image push and application playbook apply.

## Ansible Playbook Apply

`ANSIBLE_PLAYBOOK_APPLY` tasks run the configured cluster playbook image through Docker-in-Docker.

Runtime configuration:

```env
HARBOR_HOST=harbor-sh.haivivi.cn
HARBOR_USERNAME=robot$cyclops-test-deployer
HARBOR_PASSWORD=...
CYCLOPS_CONTAINER_REGISTRY_CONFIG_PATH=data/container-registry.config.json
```

The runner uses its own `data/container-registry.config.json` to validate image push tasks before running Docker commands. This file should include only projects that the runner is allowed to push to; for example, the runner config excludes proxy/cache projects such as `docker-io`.

By default, the runner reads the kubeconfig from `KUBERNETES_KUBECONFIG_PATH`, falling back to `data/kube_config.placeholder`. Mount a real kubeconfig into the runner container and set `KUBERNETES_KUBECONFIG_PATH` when playbook deployment needs cluster access.

The runner copies the kubeconfig into the cluster playbook container at `/tmp/cyclops-kubeconfig` and sets `KUBECONFIG=/tmp/cyclops-kubeconfig`. This avoids depending on Docker-in-Docker host bind mount paths being visible from both the runner and dind containers.

If an application playbook config includes `externalHelmChart.registry`, the runner passes that value into the playbook container as `EXTERNAL_HELM_CHART_REGISTRY` and runs `helm registry login` before `ansible-playbook`. This uses the same `HARBOR_USERNAME` and `HARBOR_PASSWORD` credentials that the runner uses for Docker registry login.

Vault configuration:

```env
RUNNER_ANSIBLE_VAULT_PASSWORD_FILE=/run/secrets/ansible-vault-pass
```

The runner defaults to `data/vault_pass.placeholder`, so the cluster playbook container always receives a vault password file. Override `RUNNER_ANSIBLE_VAULT_PASSWORD_FILE` when a playbook needs the real vault password. The runner copies the selected file into the cluster playbook container and sets `ANSIBLE_VAULT_PASSWORD_FILE=/tmp/cyclops-ansible-vault-password`.
