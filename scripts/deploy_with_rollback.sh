#!/usr/bin/env bash
# =====================================================================
#  Déploiement maîtrisé avec retour arrière automatique
#
#  1. Relève la version actuellement en service (GET /api/health).
#  2. Déploie la nouvelle version (scripts/k8s_deploy.sh).
#  3. Vérifie la nouvelle version avec scripts/smoke_test.py.
#  4. En cas d'échec (pods jamais prêts OU smoke test KO) :
#       kubectl rollout undo -> vérifie que l'ancienne version répond
#       de nouveau -> termine en ÉCHEC avec un message clair.
#
#  Usage :
#    bash scripts/deploy_with_rollback.sh <namespace> <version> <image-api> <image-web>
#  Exemple :
#    bash scripts/deploy_with_rollback.sh preprod 1a2b3c4 \
#      ghcr.io/moi/realworld-api:1a2b3c4 ghcr.io/moi/realworld-web:1a2b3c4
#
#  Variables optionnelles : PORT (défaut 18090), PYTHON (défaut python3),
#  ROLLOUT_TIMEOUT (défaut 180s, transmis à k8s_deploy.sh).
#  Code de sortie : 0 = nouvelle version en service, 1 = échec (avec ou sans retour arrière).
# =====================================================================
set -uo pipefail # pas de "-e" : on gère nous-mêmes les échecs pour pouvoir revenir en arrière

if [ $# -ne 4 ]; then
  echo "Usage : $0 <namespace> <version> <image-api> <image-web>" >&2
  exit 2
fi

NAMESPACE=$1
VERSION=$2
API_IMAGE=$3
WEB_IMAGE=$4
PORT=${PORT:-18090}
URL="http://localhost:$PORT"
PYTHON=${PYTHON:-python3}
PF_LOG="${TMPDIR:-/tmp}/port-forward-$$.log"
PF_PID=""

cd "$(dirname "$0")/.."

log() { echo "[$(date +%H:%M:%S)] $*"; }

# Écrit aussi dans le résumé de la page du run GitHub Actions (si on est en CI)
summary() {
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "$*" >> "$GITHUB_STEP_SUMMARY"; fi
}

# --- Accès à l'application : port-forward vers le Service "web" -----------
# Relancé après chaque déploiement : un port-forward reste attaché à un pod,
# il casse quand ce pod est remplacé.
start_port_forward() {
  kubectl -n "$NAMESPACE" port-forward svc/web "$PORT:80" > "$PF_LOG" 2>&1 &
  PF_PID=$!
  for _ in $(seq 1 30); do
    curl -s -o /dev/null "$URL/" && return 0
    sleep 1
  done
  log "Le port-forward ne répond pas :"; cat "$PF_LOG"
  return 1
}

stop_port_forward() {
  if [ -n "$PF_PID" ]; then
    kill "$PF_PID" 2> /dev/null
    wait "$PF_PID" 2> /dev/null
    PF_PID=""
  fi
}
trap stop_port_forward EXIT

# Version renvoyée par /api/health ("" si l'application ne répond pas)
current_version() {
  start_port_forward > /dev/null 2>&1 || { stop_port_forward; return 0; }
  local version=""
  # Plusieurs essais : la 1re requête juste après l'ouverture du port-forward peut échouer
  for _ in 1 2 3 4 5; do
    version=$(curl -s --max-time 5 "$URL/api/health" \
      | "$PYTHON" -c 'import sys, json; print(json.load(sys.stdin).get("version", ""))' 2> /dev/null)
    [ -n "$version" ] && break
    sleep 2
  done
  stop_port_forward
  echo "$version"
}

# Smoke test ; avec un argument, vérifie aussi la version qui répond
smoke_test() {
  start_port_forward || return 1
  local options=()
  if [ -n "${1:-}" ]; then options=(--expect-version "$1"); fi
  "$PYTHON" scripts/smoke_test.py "$URL" "${options[@]}" --retries 5 --delay 3
  local result=$?
  stop_port_forward
  return $result
}

# ---------------------------------------------------------------------
# 1. Version en service avant le déploiement
# ---------------------------------------------------------------------
PREVIOUS_EXISTS=false   # une version tourne-t-elle déjà ? (=> retour arrière possible)
PREVIOUS_VERSION=""
if kubectl -n "$NAMESPACE" get deployment api > /dev/null 2>&1; then
  PREVIOUS_EXISTS=true
  PREVIOUS_VERSION=$(current_version)
fi
if [ "$PREVIOUS_EXISTS" = true ]; then
  PREVIOUS_LABEL=${PREVIOUS_VERSION:-"inconnue (ne répond pas)"}
else
  PREVIOUS_LABEL="aucune"
fi
log "=== Version en service : $PREVIOUS_LABEL"
log "=== Nouvelle version   : $VERSION"
summary "### Déploiement en $NAMESPACE"
summary "- Version en service : \`$PREVIOUS_LABEL\`"
summary "- Nouvelle version : \`$VERSION\`"

# ---------------------------------------------------------------------
# 2 et 3. Déploiement puis smoke test de la nouvelle version
# ---------------------------------------------------------------------
FAILURE=""
log "=== Déploiement de la nouvelle version"
if ! bash scripts/k8s_deploy.sh "$NAMESPACE" "$API_IMAGE" "$WEB_IMAGE" "version $VERSION"; then
  FAILURE="les pods de la nouvelle version ne sont jamais devenus prêts"
else
  log "=== Smoke test de la nouvelle version"
  if ! smoke_test "$VERSION"; then
    FAILURE="le smoke test de la nouvelle version a échoué"
  fi
fi

if [ -z "$FAILURE" ]; then
  log "=== SUCCÈS : la version $VERSION est en service"
  summary "- Résultat : OK, version \`$VERSION\` déployée et vérifiée"
  kubectl -n "$NAMESPACE" rollout history deployment/api
  exit 0
fi

# ---------------------------------------------------------------------
# 4. Échec -> retour arrière
# ---------------------------------------------------------------------
log "=== ÉCHEC : $FAILURE"
summary "- Résultat : ÉCHEC, $FAILURE"

if [ "$PREVIOUS_EXISTS" = false ]; then
  log "=== Aucune version précédente : retour arrière impossible"
  summary "- Retour arrière : impossible (aucune version précédente)"
  exit 1
fi

log "=== RETOUR ARRIÈRE vers la version $PREVIOUS_LABEL (kubectl rollout undo)"
kubectl -n "$NAMESPACE" rollout undo deployment/api
kubectl -n "$NAMESPACE" rollout undo deployment/web
kubectl -n "$NAMESPACE" rollout status deployment/api --timeout=120s
kubectl -n "$NAMESPACE" rollout status deployment/web --timeout=120s

log "=== Vérification de la version restaurée"
# Si la version précédente est connue, on vérifie que c'est bien elle qui répond
if smoke_test "$PREVIOUS_VERSION"; then
  log "=== RETOUR ARRIÈRE RÉUSSI : la version $PREVIOUS_LABEL répond de nouveau"
  summary "- Retour arrière : OK, version \`$PREVIOUS_LABEL\` restaurée et vérifiée"
else
  log "=== RETOUR ARRIÈRE ÉCHOUÉ : la version $PREVIOUS_LABEL ne répond pas, intervention manuelle requise"
  summary "- Retour arrière : ÉCHEC, la version précédente ne répond pas"
fi
kubectl -n "$NAMESPACE" rollout history deployment/api

# Le job échoue toujours : la nouvelle version n'a PAS été livrée
echo "::error::Déploiement de $VERSION refusé ($FAILURE). Version en service : $PREVIOUS_LABEL"
exit 1
