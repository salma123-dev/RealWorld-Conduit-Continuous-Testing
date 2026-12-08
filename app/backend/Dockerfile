# =====================================================================
#  Backend RealWorld (Nitro + Prisma + SQLite) - build multi-stage
#  Étape 1 : tout ce qu'il faut pour compiler (outils, dépendances de dev)
#  Étape 2 : uniquement ce qui tourne en production -> image plus petite,
#            beaucoup moins de vulnérabilités détectées par Trivy
# =====================================================================

# ---------- Étape 1 : construction ----------
FROM oven/bun:1 AS build
WORKDIR /app

COPY . .
RUN bun install --frozen-lockfile

ENV DATABASE_URL=file:./dev.db

# Préparation Nitro, client Prisma, compilation,
# puis création du schéma SQLite (dev.db) dès le build :
# l'outil Prisma (et ses dépendances vulnérables) n'a donc pas besoin d'être dans l'image finale.
RUN bun run prepare \
 && bun run db:generate \
 && bun run build \
 && bun run db:push

# ---------- Étape 2 : image d'exécution ----------
FROM oven/bun:1-slim
WORKDIR /app

# Applique les correctifs de sécurité Debian disponibles (signalés par Trivy)
RUN apt-get update \
 && apt-get upgrade -y --no-install-recommends \
 && rm -rf /var/lib/apt/lists/*

# .output contient le serveur compilé ET ses dépendances d'exécution (tracées par Nitro)
COPY --from=build /app/.output ./.output
COPY --from=build /app/dev.db ./dev.db

# Ne pas tourner en root : l'utilisateur "bun" existe dans l'image officielle
RUN chown -R bun:bun /app
USER bun

# Version de l'image (SHA du commit en CI), renvoyée par GET /api/health
ARG APP_VERSION=dev
# Relie l'image publiée sur GHCR à son dépôt GitHub (renseigné par le CI)
ARG SOURCE_URL=""
LABEL org.opencontainers.image.source=$SOURCE_URL

# Démonstration du retour arrière : "true" produit une version volontairement cassée
# (GET /api/health renvoie 500). À ne passer à "true" QUE dans une branche de démo.
ARG SIMULATE_BROKEN_HEALTH=false

ENV APP_VERSION=$APP_VERSION \
    SIMULATE_BROKEN_HEALTH=$SIMULATE_BROKEN_HEALTH \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATABASE_URL=file:./dev.db \
    NODE_ENV=production

EXPOSE 3000

CMD ["bun", ".output/server/index.mjs"]
