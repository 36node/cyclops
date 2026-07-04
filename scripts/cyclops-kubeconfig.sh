#!/bin/bash

set -euo pipefail

KUBECONFIG_FILE="cyclops-deployer.kubeconfig"
SERVICE_ACCOUNT="cyclops-deployer"
SERVICE_ACCOUNT_NAMESPACE="cyclops-deployer-system"
CONTEXT_NAME="$(kubectl config current-context)"
TOKEN="$(kubectl create token "${SERVICE_ACCOUNT}" -n "${SERVICE_ACCOUNT_NAMESPACE}" --duration=8760h)"
CLUSTER_NAME="$(kubectl config view --minify -o jsonpath='{.clusters[0].name}')"
SERVER="$(kubectl config view --minify -o jsonpath='{.clusters[0].cluster.server}')"
CA_DATA="$(kubectl config view --raw --minify -o jsonpath='{.clusters[0].cluster.certificate-authority-data}')"
CA_FILE="$(mktemp)"
trap 'rm -f "${CA_FILE}"' EXIT

echo "${CA_DATA}" | base64 --decode > "${CA_FILE}"

kubectl config --kubeconfig "${KUBECONFIG_FILE}" set-cluster "${CLUSTER_NAME}" \
  --server="${SERVER}" \
  --certificate-authority="${CA_FILE}" \
  --embed-certs=true

kubectl config --kubeconfig "${KUBECONFIG_FILE}" set-credentials "${SERVICE_ACCOUNT}" \
  --token="${TOKEN}"

kubectl config --kubeconfig "${KUBECONFIG_FILE}" set-context "${CONTEXT_NAME}" \
  --cluster="${CLUSTER_NAME}" \
  --user="${SERVICE_ACCOUNT}" \
  --namespace=default

kubectl config --kubeconfig "${KUBECONFIG_FILE}" use-context "${CONTEXT_NAME}"
