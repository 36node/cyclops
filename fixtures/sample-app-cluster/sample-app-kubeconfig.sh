TOKEN="$(kubectl create token sample-app-deployer -n sample-app-deployer-system --duration=8760h)"
CLUSTER_NAME="$(kubectl config view --minify -o jsonpath='{.clusters[0].name}')"
SERVER="$(kubectl config view --minify -o jsonpath='{.clusters[0].cluster.server}')"
CA_DATA="$(kubectl config view --raw --minify -o jsonpath='{.clusters[0].cluster.certificate-authority-data}')"
CA_FILE="$(mktemp)"
echo "${CA_DATA}" | base64 --decode > "${CA_FILE}"

kubectl config --kubeconfig sample-app-deployer.kubeconfig set-cluster "${CLUSTER_NAME}" \
  --server="${SERVER}" \
  --certificate-authority="${CA_FILE}" \
  --embed-certs=true

rm -f "${CA_FILE}"

kubectl config --kubeconfig sample-app-deployer.kubeconfig set-credentials sample-app-deployer \
  --token="${TOKEN}"

kubectl config --kubeconfig sample-app-deployer.kubeconfig set-context stage-cluster-2 \
  --cluster="${CLUSTER_NAME}" \
  --user=sample-app-deployer \
  --namespace=sample-app-uat

kubectl config --kubeconfig sample-app-deployer.kubeconfig use-context stage-cluster-2