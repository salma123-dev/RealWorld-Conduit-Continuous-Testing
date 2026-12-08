#!/usr/bin/env python3
"""
Smoke test : vérifie en quelques secondes qu'un déploiement de RealWorld Conduit répond.

Utilisé après chaque déploiement (prévisualisation, préproduction). Si une vérification
échoue, le pipeline déclenche un retour arrière.

Usage :
    python scripts/smoke_test.py http://localhost:18080
    python scripts/smoke_test.py http://localhost:18080 --retries 10 --delay 3
    python scripts/smoke_test.py http://localhost:18080 --expect-version 1a2b3c4

L'URL de base est celle du frontend (nginx), qui relaie /api vers l'API :
on teste donc toute la chaîne navigateur -> nginx -> API -> base.

Code de sortie : 0 si toutes les vérifications passent, 1 sinon.
Aucune dépendance : uniquement la bibliothèque standard de Python (3.8+).
"""

import argparse
import json
import sys
import time
import urllib.error
import urllib.request


def http_get(url, timeout):
    """Fait un GET et renvoie (code HTTP, corps en texte). Une erreur réseau donne le code 0."""
    request = urllib.request.Request(url, headers={"User-Agent": "smoke-test"})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, response.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as error:  # réponse reçue, mais code 4xx/5xx
        return error.code, error.read().decode("utf-8", errors="replace")
    except (urllib.error.URLError, OSError) as error:  # pas de réponse du tout
        return 0, str(error)


# ---------------------------------------------------------------------------
# Les vérifications. Chacune reçoit (code, corps) et renvoie (succès, détail).
# ---------------------------------------------------------------------------

def check_health(status, body, expected_version):
    if status != 200:
        return False, f"HTTP {status}"
    data = json.loads(body)
    if data.get("status") != "ok":
        return False, f"status = {data.get('status')!r}"
    version = data.get("version")
    if expected_version and version != expected_version:
        return False, f"version {version!r}, attendue {expected_version!r}"
    return True, f"version {version}, base {data.get('database')}"


def check_articles(status, body, _):
    if status != 200:
        return False, f"HTTP {status}"
    articles = json.loads(body).get("articles")
    if not isinstance(articles, list):
        return False, "le champ 'articles' n'est pas une liste"
    return True, f"{len(articles)} article(s) renvoyé(s)"


def check_homepage(status, body, _):
    if status != 200:
        return False, f"HTTP {status}"
    if "<app-root" not in body:
        return False, "la page ne contient pas l'application Angular (<app-root>)"
    return True, "application Angular servie"


CHECKS = [
    # (nom affiché, chemin, fonction de vérification)
    ("Santé de l'API", "/api/health", check_health),
    ("Liste des articles", "/api/articles?limit=5", check_articles),
    ("Page d'accueil", "/", check_homepage),
]


def run_check(base_url, path, check, args):
    """Exécute une vérification, en la retentant si elle échoue (le service peut démarrer)."""
    url = base_url + path
    detail = ""
    for attempt in range(1, args.retries + 1):
        status, body = http_get(url, args.timeout)
        if status == 0:  # aucune réponse : service arrêté, port fermé, délai dépassé...
            ok, detail = False, f"pas de réponse ({body})"
        else:
            try:
                ok, detail = check(status, body, args.expect_version)
            except (ValueError, AttributeError):  # JSON invalide ou inattendu
                ok, detail = False, f"HTTP {status}, réponse illisible"
        if ok:
            return True, detail, attempt
        if attempt < args.retries:
            print(f"   ... {path} : {detail}, nouvel essai dans {args.delay}s ({attempt}/{args.retries})")
            time.sleep(args.delay)
    return False, detail, args.retries


def main():
    parser = argparse.ArgumentParser(description="Smoke test d'un déploiement RealWorld Conduit")
    parser.add_argument("base_url", help="URL du frontend, ex. http://localhost:18080")
    parser.add_argument("--timeout", type=float, default=5, help="délai max d'une requête, en secondes (défaut 5)")
    parser.add_argument("--retries", type=int, default=5, help="nombre d'essais par vérification (défaut 5)")
    parser.add_argument("--delay", type=float, default=2, help="pause entre deux essais, en secondes (défaut 2)")
    parser.add_argument("--expect-version", help="version attendue dans /api/health (ex. SHA du commit)")
    args = parser.parse_args()

    base_url = args.base_url.rstrip("/")
    print(f"Smoke test de {base_url}")

    results = []
    for name, path, check in CHECKS:
        ok, detail, attempts = run_check(base_url, path, check, args)
        results.append((name, path, ok, detail, attempts))

    # Résumé lisible, aussi bien dans un terminal que dans les logs du CI
    print()
    for name, path, ok, detail, attempts in results:
        mark = "OK   " if ok else "ECHEC"
        print(f"[{mark}] {name:<20} {path:<24} {detail} ({attempts} essai(s))")

    failed = sum(1 for result in results if not result[2])
    print()
    if failed:
        print(f"RÉSULTAT : ÉCHEC, {failed}/{len(results)} vérification(s) en erreur")
        return 1
    print(f"RÉSULTAT : OK, {len(results)}/{len(results)} vérifications réussies")
    return 0


if __name__ == "__main__":
    sys.exit(main())
