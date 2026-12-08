# ---------- Étape 1 : construction de l'application Angular ----------
FROM oven/bun:1 AS build
WORKDIR /app

# Dépendances d'abord (meilleur cache Docker). --ignore-scripts : évite "husky install" qui exige git.
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts

COPY . .

# L'URL de l'API est codée en dur dans l'intercepteur : on la remplace au build.
# Par défaut "/api" : nginx relaie ensuite vers le conteneur de l'API (pas de CORS).
ARG API_URL=/api
RUN sed -i "s#https://api.realworld.show/api#${API_URL}#" src/app/core/interceptors/api.interceptor.ts \
 && bun run build

# ---------- Étape 2 : image finale légère servie par nginx ----------
FROM nginx:alpine
# Relie l'image publiée sur GHCR à son dépôt GitHub (renseigné par le CI)
ARG SOURCE_URL=""
LABEL org.opencontainers.image.source=$SOURCE_URL
# Applique les correctifs de sécurité Alpine disponibles (ex. libxml2) signalés par Trivy
RUN apk upgrade --no-cache
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/angular-conduit/browser /usr/share/nginx/html
EXPOSE 80
