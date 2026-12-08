/**
 * GET /api/health - route de santé de l'API.
 *
 * Utilisée par :
 *  - Kubernetes (readinessProbe / livenessProbe) pour savoir si le pod peut recevoir du trafic ;
 *  - le script scripts/smoke_test.py après chaque déploiement.
 *
 * Réponse 200 : {"status": "ok", "version": "<sha du commit>", "database": "ok"}
 * Réponse 503 : la base de données ne répond pas.
 * Réponse 500 : panne simulée (SIMULATE_BROKEN_HEALTH=true), voir ci-dessous.
 */
export default defineEventHandler(async () => {
    // Version de l'image, injectée au build (ARG APP_VERSION du Dockerfile)
    const version = process.env.APP_VERSION ?? 'dev';

    // DÉMONSTRATION DU RETOUR ARRIÈRE UNIQUEMENT.
    // Désactivé par défaut. Si SIMULATE_BROKEN_HEALTH=true, l'API démarre
    // normalement mais se déclare en panne : la readinessProbe échoue,
    // le déploiement n'aboutit jamais et la préproduction revient en arrière.
    if (process.env.SIMULATE_BROKEN_HEALTH === 'true') {
        throw createError({
            statusCode: 500,
            data: { status: 'error', version, reason: 'panne simulée (SIMULATE_BROKEN_HEALTH=true)' },
        });
    }

    try {
        // Requête minimale : prouve que l'API arrive à parler à la base SQLite
        await usePrisma().$queryRaw`SELECT 1`;
    } catch {
        throw createError({
            statusCode: 503,
            data: { status: 'error', version, database: 'unreachable' },
        });
    }

    return { status: 'ok', version, database: 'ok' };
});
