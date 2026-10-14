#!/usr/bin/env sh
set -eu

show_usage() {
  cat <<'EOF'
sample-app-cluster Ansible runtime image

Usage:
  docker run --rm \
    -v /path/to/prepared.kubeconfig:/tmp/cyclops-kubeconfig:rw \
    -v /path/to/.ansible/.vault_pass:/tmp/cyclops-ansible-vault-password:ro \
    -e KUBECONFIG=/tmp/cyclops-kubeconfig \
    -e ANSIBLE_VAULT_PASSWORD_FILE=/tmp/cyclops-ansible-vault-password \
    harbor-sh.haivivi.cn/cyclops/cluster:dev \
    ansible-playbook \
    -i inventories/z-haivivi-stage \
    playbooks/sites/sample-app/deploy.yaml

Environment:
  KUBECONFIG                      Read-write kubeconfig path.
  ANSIBLE_VAULT_PASSWORD_FILE     Vault password path used directly by Ansible.

Versions:
EOF
  ansible-playbook --version | sed -n '1,2p'
  kubectl version --client=true
  helm version --short
}

if [ "$#" -eq 0 ]; then
  show_usage
  exit 0
fi

cd /workspace
exec "$@"
