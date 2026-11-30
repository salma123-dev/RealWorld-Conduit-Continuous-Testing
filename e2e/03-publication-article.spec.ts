import { test, expect } from '@playwright/test';
import { registerViaApi, loginWithToken } from './helpers';

test.describe("Parcours 3 - Publication d'articles", () => {
  test('publier, retrouver, modifier puis supprimer un article', async ({ page, request }) => {
    const user = await registerViaApi(request);
    await loginWithToken(page, user);

    const title = `Article E2E ${Date.now()}`;
    const tag = `e2e${Date.now()}`;

    // Publication
    await page.goto('/editor');
    await page.getByPlaceholder('Article Title').fill(title);
    await page.getByPlaceholder("What's this article about?").fill('Résumé écrit par Playwright');
    await page.getByPlaceholder('Write your article (in markdown)').fill('## Sous-titre\n\nCorps **en gras**.');
    await page.getByPlaceholder('Enter tags').fill(tag);
    await page.getByPlaceholder('Enter tags').press('Enter');
    await expect(page.locator('.tag-list')).toContainText(tag);
    await page.getByRole('button', { name: 'Publish Article' }).click();

    // Page de l'article
    await expect(page).toHaveURL(/\/article\//);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Sous-titre' })).toBeVisible(); // markdown rendu
    await expect(page.locator('.article-content .tag-list')).toContainText(tag);
    await expect(page.locator('.banner .author')).toHaveText(user.username);

    // L'article apparaît sur le profil de l'auteur
    await page.goto(`/profile/${user.username}`);
    await expect(page.getByRole('heading', { name: title })).toBeVisible();

    // Modification
    await page.getByRole('heading', { name: title }).click();
    await page.locator('.banner').getByRole('link', { name: 'Edit Article' }).click();
    const newTitle = `${title} (modifié)`;
    await page.getByPlaceholder('Article Title').fill(newTitle);
    await page.getByRole('button', { name: 'Publish Article' }).click();
    await expect(page.getByRole('heading', { level: 1, name: newTitle })).toBeVisible();

    // Suppression
    await page.locator('.banner').getByRole('button', { name: 'Delete Article' }).click();
    await expect(page).toHaveURL('/');
    await page.goto(`/profile/${user.username}`);
    await expect(page.getByRole('heading', { name: newTitle })).toHaveCount(0);
  });

  test('un article sans titre est refusé', async ({ page, request }) => {
    const user = await registerViaApi(request);
    await loginWithToken(page, user);

    await page.goto('/editor');
    await page.getByPlaceholder("What's this article about?").fill('Sans titre');
    await page.getByPlaceholder('Write your article (in markdown)').fill('Corps');
    await page.getByRole('button', { name: 'Publish Article' }).click();

    await expect(page.locator('.error-messages li')).not.toHaveCount(0);
    await expect(page).toHaveURL(/\/editor/);
  });
});
