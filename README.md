# Continuous Testing & DevSecOps – RealWorld Conduit
-Projet démarré en septembre 2026
J'ai construit ce projet pour pratiquer le test continu et le DevSecOps sur une vraie application : [RealWorld Conduit](https://github.com/realworld-apps/realworld), un clone de Medium avec une API Nitro/Prisma (SQLite) et un frontend Angular.

L'idée est simple : aucune version ne doit arriver en production sans avoir été testée, scannée, déployée et vérifiée. Et si une version cassée passe quand même, elle doit être retirée automatiquement.

## Ce que fait le projet

- Des tests API avec Postman/Newman (226 assertions) et des tests E2E avec Playwright sur les 4 parcours critiques : inscription, connexion, publication d'articles, commentaires.
- Un scan des images Docker avec Trivy. Après durcissement des images, il ne reste plus aucune vulnérabilité critique.
- Un test de charge avec k6 (p95 autour de 22 ms, 0 % d'erreurs).
- Un pipeline GitHub Actions avec 5 Quality Gates bloquantes : Newman, Playwright, Trivy, et k6 pour la latence et le taux d'erreur.
- Des images versionnées par SHA de commit sur GitHub Container Registry.
- Un environnement de prévisualisation Kubernetes pour chaque pull request.
- Une préproduction avec retour arrière automatique.










## Lancer le projet en local

Il faut Docker Desktop, Node.js 20 et Python 3.

```bash
npm install
npx playwright install chromium
docker compose up -d --build
```



Pour lancer les tests :

```bash
npm run test:api        # Newman
npm run test:e2e        # Playwright
npm run test:security   # Trivy
npm run test:perf       # k6
python scripts/smoke_test.py http://localhost:4200
```

Les rapports sont générés dans le dossier `reports/`.

## Kubernetes en local

Il faut en plus kind et kubectl.

```bash
kind create cluster --name realworld
kind load docker-image realworld-api:local realworld-web:local --name realworld
bash scripts/k8s_deploy.sh demo realworld-api:local realworld-web:local
kubectl -n demo port-forward svc/web 18081:80
```

L'application est disponible sur http://localhost:18081.



## Quelques choix

- **SQLite plutôt qu'une base séparée.** C'est le choix de l'application d'origine. L'API tourne donc avec une seule réplique, et chaque déploiement repart d'une base vide. Pour une vraie production, je passerais à PostgreSQL.

- **Le tag `:latest` n'est posé qu'après une préproduction réussie.** Il désigne toujours une version validée

- **Une route `/api/health` a été ajoutée à l'API.** Elle sert aux probes Kubernetes et au smoke test, et renvoie la version déployée

- **Les tests ont trouvé un vrai défaut sur l'API publique RealWorld** Elle accepte une inscription avec un e-mail déjà utilisé. J'ai laissé les tests tels quels au lieu de les assouplir


## Organisation du dépôt

```
.github/workflows/ci.yml   le pipeline
api-tests/                 collection Postman
e2e/                       tests Playwright
perf/                      test de charge k6
k8s/                       manifestes Kubernetes
scripts/                   déploiement, retour arrière, smoke test
app/                       l'application (backend et frontend)
```

## Crédits

L'application vient du projet open source [RealWorld](https://github.com/realworld-apps/realworld) (licence MIT). Les tests, la conteneurisation, le pipeline et le déploiement Kubernetes sont mon travail
