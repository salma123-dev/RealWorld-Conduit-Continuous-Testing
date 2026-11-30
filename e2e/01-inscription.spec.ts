import { test, expect } from '@playwright/test';
import { uniqueUser, registerViaApi, navUserLink } from './helpers';

test.describe('Parcours 1 - Inscription', () => {
  test('un nouvel utilisateur crée son compte et se retrouve connecté', async ({ page }) => {
    const user = uniqueUser('signup');

    await page.goto('/register');
    await expect(page.getByRole('heading', { name: 'Sign up' })).toBeVisible();

    await page.getByPlaceholder('Username').fill(user.username);
    await page.getByPlaceholder('Email').fill(user.email);
    await page.getByPlaceholder('Password').fill(user.password);
    await page.getByRole('button', { name: 'Sign up' }).click();

    // Redirigé vers l'accueil, connecté
    await expect(page).toHaveURL('/');
    await expect(navUserLink(page, user.username)).toBeVisible();
    await expect(page.getByRole('link', { name: 'New Article' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in' })).toHaveCount(0);
  });

  test("l'inscription avec un email déjà utilisé est refusée", async ({ page, request }) => {
    const existing = await registerViaApi(request, uniqueUser('dup'));

    await page.goto('/register');
    await page.getByPlaceholder('Username').fill(`autre${Date.now()}`);
    await page.getByPlaceholder('Email').fill(existing.email);
    await page.getByPlaceholder('Password').fill('Autre-mdp-123');
    await page.getByRole('button', { name: 'Sign up' }).click();

    await expect(page.locator('.error-messages li')).not.toHaveCount(0);
    await expect(page).toHaveURL(/\/register$/);
  });

  test('le bouton est désactivé tant que le formulaire est incomplet', async ({ page }) => {
    await page.goto('/register');
    await page.getByPlaceholder('Username').fill('incomplet');
    await expect(page.getByRole('button', { name: 'Sign up' })).toBeDisabled();
  });
});
