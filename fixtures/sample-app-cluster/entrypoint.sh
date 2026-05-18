#!/usr/bin/env sh
set -eu

show_usage() {
  cat <<'EOF'
sample-app-cluster Ansible runtime image

Usage:
  docker run --rm \
    -v /path/to/kubeconfig:/kubeconfig/source:ro \
    -e KUBECONFIG_SOURCE=/kubeconfig/source \
    harbor.36node.com/cyclops/cluster:dev \
    -i inventories/z-aliyun-stage \
    playbooks/sites/sample-app/deploy.yaml

Environment:
  KUBECONFIG_SOURCE              Read-only kubeconfig path to copy before running.
  ANSIBLE_VAULT_PASSWORD_SOURCE  Optional read-only vault password path to copy.
  ANSIBLE_VAULT_PASSWORD_FILE    Optional vault password path used directly by Ansible.

Versions:
EOF
  ansible-playbook --version | sed -n '1,2p'
  kubectl version --client=true
  helm version --short
}

prepare_kubeconfig() {
  if [ -z "${KUBECONFIG_SOURCE:-}" ]; then
    return
  fi

  if [ ! -f "$KUBECONFIG_SOURCE" ]; then
    echo "KUBECONFIG_SOURCE does not exist: $KUBECONFIG_SOURCE" >&2
    exit 1
  fi

  cp "$KUBECONFIG_SOURCE" /tmp/kubeconfig
  chmod 600 /tmp/kubeconfig
  export KUBECONFIG=/tmp/kubeconfig
}

prepare_vault_password() {
  if [ -n "${ANSIBLE_VAULT_PASSWORD_SOURCE:-}" ]; then
    if [ ! -f "$ANSIBLE_VAULT_PASSWORD_SOURCE" ]; then
      echo "ANSIBLE_VAULT_PASSWORD_SOURCE does not exist: $ANSIBLE_VAULT_PASSWORD_SOURCE" >&2
      exit 1
    fi

    cp "$ANSIBLE_VAULT_PASSWORD_SOURCE" /tmp/ansible-vault-pass
    chmod 600 /tmp/ansible-vault-pass
    export ANSIBLE_VAULT_PASSWORD_FILE=/tmp/ansible-vault-pass
    return
  fi

  if [ -n "${ANSIBLE_VAULT_PASSWORD_FILE:-}" ]; then
    if [ ! -f "$ANSIBLE_VAULT_PASSWORD_FILE" ]; then
      echo "ANSIBLE_VAULT_PASSWORD_FILE does not exist: $ANSIBLE_VAULT_PASSWORD_FILE" >&2
      exit 1
    fi

    return
  fi

  # ansible.cfg points to ~/.ansible/.vault_pass. Provide a harmless default so
  # commands that do not decrypt vault data do not fail just because it is absent.
  printf '%s\n' 'unused-vault-password' > /tmp/ansible-vault-pass
  chmod 600 /tmp/ansible-vault-pass
  export ANSIBLE_VAULT_PASSWORD_FILE=/tmp/ansible-vault-pass
}

if [ "$#" -eq 0 ]; then
  show_usage
  exit 0
fi

prepare_kubeconfig
prepare_vault_password

exec ansible-playbook "$@"
