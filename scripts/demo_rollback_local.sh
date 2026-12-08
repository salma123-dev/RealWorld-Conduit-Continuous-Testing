#!/usr/bin/env bash
# =====================================================================
#  Démonstration locale du retour arrière automatique (cluster kind)
#
#  1. Construit deux versions de l'API :
#       "stable"  : normale
#       "cassee"  : SIMULATE_BROKEN_HEALTH=true -> /api/health renvoie 500
#  2. Déploie "stable" (la "production"), puis tente de déployer "cassee"
#     avec scripts/deploy_with_rollback.sh.
#  3. Résultat attendu : pods "cassee" jamais prêts -> rollout undo ->
#     "stable" répond de nouveau -> le script se termine en ÉCHEC (code 1).
#
#  Prérequis : Docker, kind, kubectl, Python, et les images locales
#  (docker compose build). Le cluster kind est créé s'il n'existe pas.
#
#  Usage : bash scripts/demo_rollback_local.sh
#  Variables : CLUSTER (défaut realworld), NAMESPACE (défaut demo-rollback),
#              PYTHON (défaut python3 ; "python" sous Windows)
# =====================================================================
set -euo pipefail

CLUSTER=${CLUSTER:-realworld}
NAMESPACE=${NAMESPACE:-demo-rollback}
export PYTHON=${PYTHON:-python3}
export ROLLOUT_TIMEOUT=${ROLLOUT_TIMEOUT:-60s} # la version cassée ne sera jamais prête : inutile d'attendre 3 min

cd "$(dirname "$0")/.."
log() { echo; echo "##### $*"; }

command -v kind > /dev/null || { echo "kind introuvable dans le PATH (rouvre le terminal après l'installation)"; exit 2; }

log "1/4 Cluster kind \"$CLUSTER\""
kind get clusters | grep -qx "$CLUSTER" || kind create cluster --name "$CLUSTER" --wait 90s
kubectl config use-context "kind-$CLUSTER" > /dev/null

log "2/4 Construction des versions \"stable\" et \"cassee\" de l'API"
docker build -q --build-arg APP_VERSION=stable -t realworld-api:stable app/backend > /dev/null
docker build -q --build-arg APP_VERSION=cassee --build-arg SIMULATE_BROKEN_HEALTH=true \
  -t realworld-api:cassee app/backend > /dev/null
docker tag realworld-web:local realworld-web:stable
docker tag realworld-web:local realworld-web:cassee
kind load docker-image realworld-api:stable realworld-api:cassee \
  realworld-web:stable realworld-web:cassee --name "$CLUSTER" > /dev/null

log "3/4 Déploiement de la version \"stable\" (production simulée)"
kubectl delete namespace "$NAMESPACE" --ignore-not-found --wait=true > /dev/null
bash scripts/k8s_deploy.sh "$NAMESPACE" realworld-api:stable realworld-web:stable "production - version stable"

log "4/4 Tentative de déploiement de la version \"cassee\""
if bash scripts/deploy_with_rollback.sh "$NAMESPACE" cassee realworld-api:cassee realworld-web:cassee; then
  echo; echo "INATTENDU : la version cassée a été acceptée"
  exit 1
fi

echo
echo "DÉMO RÉUSSIE : la version cassée a été refusée et la version \"stable\" a été restaurée."
echo "Pour voir l'historique : kubectl -n $NAMESPACE rollout history deployment/api"
