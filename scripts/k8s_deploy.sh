#!/usr/bin/env bash
# =====================================================================
#  Déploie RealWorld Conduit (API + frontend) dans un namespace Kubernetes
#  et attend que le déploiement soit réellement prêt.
#
#  Usage :
#    bash scripts/k8s_deploy.sh <namespace> <image-api> <image-web> [description]
#  Exemple :
#    bash scripts/k8s_deploy.sh preview-pr-12 realworld-api:local realworld-web:local "PR #12"
#
#  Utilisé par le CI (prévisualisation et préproduction) et en local.
#  Variables optionnelles :
#    JWT_SECRET       secret JWT (sinon un secret aléatoire est généré)
#    ROLLOUT_TIMEOUT  attente max du déploiement (défaut 180s)
#
#  Code de sortie : 0 si les pods sont prêts, 1 sinon (avec un diagnostic).
# =====================================================================
set -euo pipefail

if [ $# -lt 3 ]; then
  echo "Usage : $0 <namespace> <image-api> <image-web> [description]" >&2
  exit 2
fi

NAMESPACE=$1
API_IMAGE=$2
WEB_IMAGE=$3
DESCRIPTION=${4:-"api=$API_IMAGE web=$WEB_IMAGE"}
TIMEOUT=${ROLLOUT_TIMEOUT:-180s}

# Se placer à la racine du dépôt (le script peut être lancé de n'importe où)
cd "$(dirname "$0")/.."

log() { echo "[$(date +%H:%M:%S)] $*"; }

# Affiche l'état du namespace pour comprendre un échec
diagnostic() {
  log "----- Diagnostic du namespace $NAMESPACE -----"
  kubectl -n "$NAMESPACE" get deployments,pods -o wide || true
  kubectl -n "$NAMESPACE" get events --sort-by=.lastTimestamp | tail -n 15 || true
  log "----- Derniers logs de l'API -----"
  kubectl -n "$NAMESPACE" logs deployment/api --tail=30 || true
}

# 1. Namespace (créé seulement s'il n'existe pas)
log "Namespace : $NAMESPACE"
kubectl create namespace "$NAMESPACE" --dry-run=client -o yaml | kubectl apply -f - > /dev/null

# 2. Secret JWT : créé une seule fois, jamais écrit dans le dépôt
if ! kubectl -n "$NAMESPACE" get secret realworld-secrets > /dev/null 2>&1; then
  SECRET=${JWT_SECRET:-$(openssl rand -hex 32)}
  kubectl -n "$NAMESPACE" create secret generic realworld-secrets \
    --from-literal=jwt-secret="$SECRET" > /dev/null
  log "Secret realworld-secrets créé"
fi

# 3. Application des manifestes avec les images demandées.
#    Les manifestes référencent les images ":local" : on les remplace à la volée.
#    Chaque changement d'image crée une nouvelle révision -> "kubectl rollout undo" possible.
log "Déploiement de : $DESCRIPTION"
log "  image API      : $API_IMAGE"
log "  image frontend : $WEB_IMAGE"
sed "s#image: realworld-api:local#image: $API_IMAGE#" k8s/api.yaml | kubectl -n "$NAMESPACE" apply -f -
sed "s#image: realworld-web:local#image: $WEB_IMAGE#" k8s/web.yaml | kubectl -n "$NAMESPACE" apply -f -

# Description visible dans "kubectl rollout history"
kubectl -n "$NAMESPACE" annotate deployment/api deployment/web \
  kubernetes.io/change-cause="$DESCRIPTION" --overwrite > /dev/null

# 4. Attente : le déploiement n'est réussi que si les readinessProbes passent
for DEPLOYMENT in api web; do
  if ! kubectl -n "$NAMESPACE" rollout status "deployment/$DEPLOYMENT" --timeout="$TIMEOUT"; then
    log "ÉCHEC : deployment/$DEPLOYMENT n'est pas prêt après $TIMEOUT"
    diagnostic
    exit 1
  fi
done

log "Déploiement réussi dans $NAMESPACE"
