import { APIRequestContext, Page, expect } from '@playwright/test';

export type TestUser = { username: string; email: string; password: string; token?: string };

/** Utilisateur unique à chaque appel : les tests ne dépendent d'aucune donnée existante. */
export function uniqueUser(prefix = 'e2e'): TestUser {
  const id = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  return {
    username: `${prefix}${id}`,
    email: `${prefix}${id}@test.local`,
    password: `Pw-${id}`,
  };
}

/** Crée un utilisateur directement via l'API (préparation rapide, hors du parcours testé). */
export async function registerViaApi(request: APIRequestContext, user = uniqueUser()): Promise<TestUser> {
  const res = await request.post('/api/users', { data: { user } });
  expect(res.status(), 'inscription via API').toBe(201);
  const body = await res.json();
  return { ...user, token: body.user.token };
}

/** Crée un article via l'API pour l'utilisateur donné. */
export async function createArticleViaApi(request: APIRequestContext, user: TestUser, title: string) {
  const res = await request.post('/api/articles', {
    headers: { Authorization: `Token ${user.token}` },
    data: { article: { title, description: 'Préparé par le test', body: 'Contenu de test', tagList: [] } },
  });
  expect(res.status(), 'création article via API').toBe(201);
  return (await res.json()).article as { slug: string; title: string };
}

/** Connecte l'utilisateur sans passer par l'écran de login (le front lit le token dans localStorage). */
export async function loginWithToken(page: Page, user: TestUser) {
  await page.addInitScript((token) => window.localStorage.setItem('jwtToken', token), user.token!);
}

/** Lien du profil dans la barre de navigation : preuve que l'utilisateur est connecté. */
export function navUserLink(page: Page, username: string) {
  return page.locator('nav').getByRole('link', { name: username });
}
