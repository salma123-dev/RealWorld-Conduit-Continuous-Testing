import { test, expect } from '@playwright/test';
import { registerViaApi, navUserLink } from './helpers';

test.describe('Parcours 2 - Authentification', () => {
  test('connexion, session conservée après rechargement, puis déconnexion', async ({ page, request }) => {
    const user = await registerViaApi(request);

    // Connexion
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await page.getByPlaceholder('Email').fill(user.email);
    await page.getByPlaceholder('Password').fill(user.password);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL('/');
    await expect(navUserLink(page, user.username)).toBeVisible();

    // La session survit à un rechargement (token conservé)
    await page.reload();
    await expect(navUserLink(page, user.username)).toBeVisible();

    // Déconnexion depuis les paramètres
    await page.getByRole('link', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Or click here to logout.' }).click();

    await expect(page.locator('nav').getByRole('link', { name: 'Sign in' })).toBeVisible();
    await expect(navUserLink(page, user.username)).toHaveCount(0);
    expect(await page.evaluate(() => window.localStorage.getItem('jwtToken'))).toBeFalsy();
  });

  test('un mauvais mot de passe affiche une erreur et ne connecte pas', async ({ page, request }) => {
    const user = await registerViaApi(request);

    await page.goto('/login');
    await page.getByPlaceholder('Email').fill(user.email);
    await page.getByPlaceholder('Password').fill('mauvais-mot-de-passe');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.locator('.error-messages li')).not.toHaveCount(0);
    await expect(page).toHaveURL(/\/login$/);
    await expect(navUserLink(page, user.username)).toHaveCount(0);
  });

  test("une page protégée redirige vers la connexion quand on n'est pas connecté", async ({ page }) => {
    await page.goto('/editor');
    await expect(page).not.toHaveURL(/\/editor/);
    await expect(page.getByRole('link', { name: 'New Article' })).toHaveCount(0);
  });
});
