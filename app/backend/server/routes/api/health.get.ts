/**
 * GET /api/health - route de santé de l'API.
 *
 * Utilisée par :
 *  - Kubernetes (readinessProbe / livenessProbe) pour savoir si le pod peut recevoir du trafic ;
 *  - le script scripts/smoke_test.py après chaque déploiement.
 *
 * Réponse 200 : {"status": "ok", "version": "<sha du commit>", "database": "ok"}
 * Réponse 503 : la base de données ne répond pas.
 */
export default defineEventHandler(async () => {
    // Version de l'image, injectée au build (ARG APP_VERSION du Dockerfile)
    const version = process.env.APP_VERSION ?? 'dev';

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
