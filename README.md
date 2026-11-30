# Continuous Testing & DevSecOps – RealWorld Conduit

Chaîne de tests continus et de sécurité autour de **RealWorld Conduit**, un clone de Medium (backend Nitro + Prisma + SQLite, frontend Angular) conteneurisé avec Docker.

Un pipeline **GitHub Actions** en **4 jobs** applique **5 Quality Gates** : toute régression fonctionnelle, faille critique ou dégradation de performance bloque le pipeline avant le déploiement.

| Outil | Rôle | Résultat actuel |
|---|---|---|
| **Postman / Newman** | Tests de l'API REST | 51 requêtes, 226 assertions, 0 échec |
| **Playwright** | Tests E2E des 4 parcours critiques | 11 tests au vert |
| **Trivy** | Scan de vulnérabilités des images Docker | 0 CRITICAL |
| **k6** | Test de charge (montée à 20 utilisateurs virtuels) | p95 ≈ 22 ms, 0 % d'erreurs |
| **Docker / Compose** | Conteneurisation de l'API, du front et des outils | API 382 Mo, front 107 Mo |
| **GitHub Actions** | Orchestration et Quality Gates | 4 jobs |

---

## Architecture

```
                    ┌──────────────── docker compose ────────────────┐
 Navigateur ──:4200──▶ web (nginx + Angular) ──/api──▶ api (Nitro :3000) ──▶ SQLite
 Playwright           └────────────────────────────────────────────────┘
 Newman, k6 ─────────────────────────:3000──────────────▲
 Trivy ──── scanne les images realworld-api:local et realworld-web:local
```

- **nginx** sert l'application Angular et relaie `/api` vers le conteneur de l'API. Le front et l'API ont donc la même origine, sans besoin de configuration CORS.
- **k6** et **Trivy** sont des services Compose du profil `tools` : ils ne démarrent qu'à la demande.

## Pipeline CI et Quality Gates

```
1. api-tests ──┬── 2. e2e-tests ──────┐
               └── 3. security-scan ──┴── 4. performance
```

| # | Gate | Job | Condition bloquante |
|---|---|---|---|
| 1 | Newman | `api-tests` | au moins 1 assertion en échec |
| 2 | Playwright | `e2e-tests` | un des 4 parcours critiques en échec |
| 3 | Trivy | `security-scan` | au moins 1 vulnérabilité **CRITICAL** dans une image |
| 4 | k6 | `performance` | temps de réponse p95 ≥ 500 ms |
| 5 | k6 | `performance` | taux d'erreur HTTP ≥ 1 % |

Choix de conception :

- **Construction unique.** Le job 1 construit les images et les transmet aux autres jobs comme artefact. On teste, scanne et mesure donc exactement les mêmes images.
- **Parallélisme.** Les tests E2E et le scan de sécurité tournent en même temps.
- **Traçabilité.** Les rapports sont publiés comme artefacts, même en cas d'échec : Newman en HTML, Playwright avec traces et vidéos, Trivy, k6. Le résumé k6 s'affiche aussi dans la page du run.
- **Secret.** `JWT_SECRET` est lu depuis les secrets GitHub. En local, une valeur de développement est utilisée.

Workflow : [`.github/workflows/ci.yml`](.github/workflows/ci.yml)

## Ce qui est testé

### Tests API – Postman / Newman ([`api-tests/`](api-tests))

| Dossier | Contenu |
|---|---|
| 0. Préparation | Warm-up, création d'un second utilisateur et d'un article d'un autre auteur |
| 1. Parcours nominal | Inscription, connexion, profil, follow, CRUD article, favoris, commentaires, tags, feed |
| 2.1 – 2.5 Négatifs | Données invalides, doublons, token absent ou invalide, droits sur les ressources d'autrui, ressources inexistantes |
| 3. Nettoyage | Suppression des données créées |

Il existe deux environnements :

- `local` : l'API Docker ;
- `public` : `api.realworld.show`.

Sur l'API publique, les tests révèlent un vrai défaut : une inscription avec un e-mail déjà utilisé est acceptée. Les tests n'ont volontairement pas été assouplis pour masquer ce défaut.

### Tests E2E – Playwright ([`e2e/`](e2e))

| Parcours | Scénarios |
|---|---|
| 1. Inscription | création de compte et connexion automatique, e-mail déjà utilisé refusé, bouton désactivé tant que le formulaire est incomplet |
| 2. Authentification | connexion, session conservée au rechargement puis déconnexion ; mauvais mot de passe ; page protégée qui redirige vers la connexion |
| 3. Publication d'article | publier, retrouver, modifier puis supprimer ; article sans titre refusé |
| 4. Commentaires | commenter puis supprimer son commentaire ; commentaire d'autrui non supprimable ; visiteur qui lit sans pouvoir commenter |

Le contexte de test (utilisateurs, articles) est préparé par l'API pour que les tests restent rapides et indépendants. Les sélecteurs sont accessibles (`getByRole`, `getByPlaceholder`). La stabilité a été vérifiée avec 33/33 réussites sur 3 répétitions.

### Sécurité – Trivy

Les images ont été durcies d'après les résultats du scan :

- **Backend** : build en deux étapes. L'image finale ne contient que le serveur compilé et la base, sans les outils de build. Les correctifs Debian sont appliqués et le serveur ne tourne plus en root.
- **Frontend** : les correctifs Alpine sont appliqués dans l'image nginx.

| Image | CRITICAL | HIGH |
|---|---|---|
| Backend, avant | 1 | 96 |
| Backend, après | **0** | 52 (sans correctif Debian publié) |
| Frontend, avant | 0 | 6 |
| Frontend, après | **0** | **0** |

La gate ne bloque que sur CRITICAL. Les HIGH sont suivies dans le rapport sans bloquer le pipeline. La gate a été vérifiée sur l'ancienne image : elle échoue bien (code 1, CVE CRITICAL sur `tar`).

### Performance – k6 ([`perf/load-test.js`](perf/load-test.js))

- Montée progressive : 0 → 10 → 20 utilisateurs virtuels, puis descente, soit environ 1 minute.
- Le scénario mélange lecture publique (articles, tags) et actions connectées (feed, commentaires).
- Seuils globaux : p95 < 500 ms, erreurs < 1 %, checks > 99 %.
- Seuils par type de requête : lecture p95 < 300 ms, écriture p95 < 800 ms.

## Lancer le projet en local

Prérequis : Docker Desktop et Node.js 20 ou plus.

```bash
npm install                    # Newman, Playwright
npx playwright install chromium

docker compose up -d --build   # API sur :3000, application sur http://localhost:4200
```

| Commande | Gate | Rapport |
|---|---|---|
| `npm run test:api` | 1 | `reports/api-report-local.html` |
| `npm run test:e2e` | 2 | `reports/playwright/` (`npm run test:e2e:report`) |
| `npm run test:security` | 3 | `reports/trivy-api.txt`, `reports/trivy-web.txt` |
| `npm run test:perf` | 4 et 5 | `reports/k6-summary.txt` |
| `npm run test:api:public` | – | tests sur l'API publique `api.realworld.show` |

Arrêt : `docker compose down`.

## Structure

```
.github/workflows/ci.yml   Pipeline : 4 jobs, 5 Quality Gates
api-tests/                 Collection Postman et environnements (local, public)
e2e/                       Tests Playwright des 4 parcours et helpers
perf/load-test.js          Test de charge k6
app/backend/               API RealWorld (Nitro, Prisma, SQLite) et Dockerfile
app/frontend/              Front Angular, Dockerfile et nginx.conf
docker-compose.yml         api, web et outils (k6, trivy)
playwright.config.ts
package.json               Scripts de test
```

## Crédits

L'application testée vient des implémentations de référence du projet [RealWorld](https://github.com/realworld-apps/realworld), sous licence MIT :

- [nitro-prisma-zod-realworld-example-app](https://github.com/realworld-apps/nitro-prisma-zod-realworld-example-app) ;
- [angular-realworld-example-app](https://github.com/realworld-apps/angular-realworld-example-app).

Les tests, la conteneurisation, le durcissement de sécurité et le pipeline CI sont propres à ce projet.
