// =====================================================================
//  Test de charge k6 - API RealWorld Conduit
//  Lancement (application démarrée avec "docker compose up -d") :
//      npm run test:perf
//  Le script est découpé selon les étapes du guide (ÉTAPE 1 à 9).
// =====================================================================

// ÉTAPE 1 - Les modules k6
//   http  : envoyer des requêtes HTTP
//   check : vérifier une réponse (comme une assertion, mais sans arrêter le test)
//   group : regrouper des requêtes pour lire les résultats par bloc
//   sleep : faire une pause (temps de réflexion d'un vrai utilisateur)
import http from 'k6/http';
import { check, group, sleep } from 'k6';

// __ENV lit les variables d'environnement. Dans docker-compose, BASE_URL = http://api:3000/api
const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000/api';
const JSON_HEADERS = { 'Content-Type': 'application/json' };

// ÉTAPE 8 - Seuil réglable : P95_MS=1 permet de prouver que la Quality Gate bloque bien le pipeline
const P95_MS = Number(__ENV.P95_MS || 500);

export const options = {
  // ÉTAPE 3 - Montée en charge progressive (au lieu de "vus: 1, duration: '10s'" de l'étape 1)
  scenarios: {
    lecteurs_et_auteurs: {
      executor: 'ramping-vus', // le nombre d'utilisateurs virtuels (VUs) varie dans le temps
      startVUs: 0,
      stages: [
        { duration: '15s', target: 10 }, // montée : 0 -> 10 VUs
        { duration: '30s', target: 20 }, // palier  : jusqu'à 20 VUs
        { duration: '10s', target: 0 },  // descente
      ],
      gracefulRampDown: '5s',
    },
  },

  // ÉTAPE 4 - Les Quality Gates
  // Si un seuil est dépassé, k6 se termine avec le code 99 -> le job CI échoue.
  thresholds: {
    http_req_duration: [`p(95)<${P95_MS}`], // Gate 4 : 95 % des requêtes en moins de 500 ms
    http_req_failed: ['rate<0.01'],         // Gate 5 : moins de 1 % de requêtes en erreur
    checks: ['rate>0.99'],                  // plus de 99 % des vérifications réussies
    // ÉTAPE 7 - Seuils séparés grâce aux tags "type"
    'http_req_duration{type:lecture}': ['p(95)<300'],
    'http_req_duration{type:ecriture}': ['p(95)<800'],
  },
};

// ÉTAPE 5 - setup() : exécuté UNE seule fois, avant les VUs.
// On crée un utilisateur et un article partagés : les VUs n'ont pas à s'inscrire
// (l'inscription hache le mot de passe, c'est coûteux et fausserait la mesure).
// Ce que setup() renvoie est passé en paramètre (data) à la fonction default.
export function setup() {
  const id = Date.now();
  const user = { username: `k6user${id}`, email: `k6user${id}@test.local`, password: `Pw-k6-${id}` };

  const reg = http.post(`${BASE_URL}/users`, JSON.stringify({ user }), { headers: JSON_HEADERS });
  check(reg, { 'setup: inscription 201': (r) => r.status === 201 });
  const token = reg.json('user.token');

  const art = http.post(
    `${BASE_URL}/articles`,
    JSON.stringify({ article: { title: `Article k6 ${id}`, description: 'Charge', body: 'Corps', tagList: ['k6'] } }),
    { headers: { ...JSON_HEADERS, Authorization: `Token ${token}` } },
  );
  check(art, { 'setup: article 201': (r) => r.status === 201 });

  return { token, slug: art.json('article.slug') };
}

// La fonction default est répétée en boucle par chaque VU pendant toute la durée du test.
export default function (data) {
  // ÉTAPE 6 - En-têtes avec le token pour les requêtes authentifiées
  const auth = { headers: { ...JSON_HEADERS, Authorization: `Token ${data.token}` } };

  // ÉTAPE 7 - group() : résultats regroupés par bloc ; tags.name : une ligne par endpoint
  group('Lecture publique', () => {
    const list = http.get(`${BASE_URL}/articles?limit=10`, { tags: { type: 'lecture', name: 'GET /articles' } });
    // ÉTAPE 2 - check() : vérifie le statut ET le contenu, sans arrêter le test en cas d'échec
    check(list, {
      'liste 200': (r) => r.status === 200,
      'liste contient des articles': (r) => Array.isArray(r.json('articles')),
    });

    const tags = http.get(`${BASE_URL}/tags`, { tags: { type: 'lecture', name: 'GET /tags' } });
    check(tags, { 'tags 200': (r) => r.status === 200 });

    const article = http.get(`${BASE_URL}/articles/${data.slug}`, {
      tags: { type: 'lecture', name: 'GET /articles/:slug' },
    });
    check(article, { 'article 200': (r) => r.status === 200 });

    const comments = http.get(`${BASE_URL}/articles/${data.slug}/comments`, {
      tags: { type: 'lecture', name: 'GET /comments' },
    });
    check(comments, { 'commentaires 200': (r) => r.status === 200 });
  });

  group('Utilisateur connecté', () => {
    const me = http.get(`${BASE_URL}/user`, { ...auth, tags: { type: 'lecture', name: 'GET /user' } });
    check(me, { 'utilisateur courant 200': (r) => r.status === 200 });

    const feed = http.get(`${BASE_URL}/articles/feed`, { ...auth, tags: { type: 'lecture', name: 'GET /articles/feed' } });
    check(feed, { 'feed 200': (r) => r.status === 200 });

    // ÉTAPE 6 - Écritures : environ 1 itération sur 3 publie un commentaire puis le supprime
    // (on nettoie derrière soi pour ne pas gonfler la base pendant le test)
    if (Math.random() < 0.33) {
      const add = http.post(
        `${BASE_URL}/articles/${data.slug}/comments`,
        JSON.stringify({ comment: { body: `Commentaire k6 VU${__VU}-${__ITER}` } }),
        { ...auth, tags: { type: 'ecriture', name: 'POST /comments' } },
      );
      check(add, { 'commentaire créé 201': (r) => r.status === 201 });

      if (add.status === 201) {
        const del = http.del(`${BASE_URL}/articles/${data.slug}/comments/${add.json('comment.id')}`, null, {
          ...auth,
          tags: { type: 'ecriture', name: 'DELETE /comments/:id' },
        });
        check(del, { 'commentaire supprimé 2xx': (r) => r.status >= 200 && r.status < 300 });
      }
    }
  });

  // ÉTAPE 2 - sleep() : sans pause, un seul VU enchaîne des centaines de requêtes par seconde
  // (c'était la réponse à la question de l'étape 1). Avec 1 s, chaque VU se comporte comme un humain.
  sleep(1);
}

// ÉTAPE 9 - handleSummary() : appelé à la fin ; on choisit ce qu'on affiche et ce qu'on enregistre.
// Les fichiers vont dans /reports, monté sur le dossier reports/ du projet par docker-compose.
export function handleSummary(data) {
  const m = data.metrics;
  const line = (name, v) => `  ${name.padEnd(28)} ${v}`;
  const text = [
    '',
    '===== Résumé k6 - RealWorld API =====',
    line('Requêtes', m.http_reqs.values.count),
    line('Débit (req/s)', m.http_reqs.values.rate.toFixed(1)),
    line('Durée p95 (ms)', m.http_req_duration.values['p(95)'].toFixed(1)),
    line('Durée moyenne (ms)', m.http_req_duration.values.avg.toFixed(1)),
    line("Taux d'erreur", (m.http_req_failed.values.rate * 100).toFixed(2) + ' %'),
    line('Checks réussis', (m.checks.values.rate * 100).toFixed(2) + ' %'),
    '',
    'Seuils (Quality Gates) :',
    ...Object.entries(data.metrics)
      .filter(([, v]) => v.thresholds)
      .flatMap(([k, v]) => Object.entries(v.thresholds).map(([t, r]) => `  ${r.ok ? 'OK   ' : 'ECHEC'} ${k} ${t}`)),
    '',
  ].join('\n');

  return {
    stdout: text,
    '/reports/k6-summary.json': JSON.stringify(data, null, 2),
    '/reports/k6-summary.txt': text,
  };
}
