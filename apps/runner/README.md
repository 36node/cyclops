# Cyclops Runner

Runner consumes BullMQ tasks and executes long-running operations such as image push and application playbook apply.

## Ansible Playbook Apply

`ANSIBLE_PLAYBOOK_APPLY` tasks run the configured cluster playbook image through Docker-in-Docker.

Runtime configuration:

```env
HARBOR_HOST=harbor.36node.com
HARBOR_USERNAME=robot$cyclops-test-deployer
HARBOR_PASSWORD=...
CYCLOPS_CONTAINER_REGISTRY_CONFIG_PATH=data/container-registry.config.json
```

The runner uses its own `data/container-registry.config.json` to validate image push tasks before running Docker commands. This file should include only projects that the runner is allowed to push to; for example, the runner config excludes proxy/cache projects such as `docker-io`.

By default, the runner reads the kubeconfig from `RUNNER_KUBECONFIG_SOURCE`, then `KUBERNETES_KUBECONFIG_PATH`, then `/run/secrets/cyclops-kubeconfig/kubeconfig`. Mount the `cyclops-kubeconfig` secret into the runner container as read-only, and set `KUBERNETES_KUBECONFIG_PATH` or `RUNNER_KUBECONFIG_SOURCE` when the environment uses a different mount path.

The runner copies the kubeconfig into the cluster playbook container at `/tmp/cyclops-kubeconfig-source` and sets `KUBECONFIG_SOURCE=/tmp/cyclops-kubeconfig-source`. This avoids depending on Docker-in-Docker host bind mount paths being visible from both the runner and dind containers.

Optional vault configuration:

```env
RUNNER_ANSIBLE_VAULT_PASSWORD_SOURCE=/run/secrets/ansible-vault-pass
```

When present, the runner copies it into the cluster playbook container and sets `ANSIBLE_VAULT_PASSWORD_SOURCE=/tmp/cyclops-ansible-vault-source`.
