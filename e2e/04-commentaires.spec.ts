import { test, expect } from '@playwright/test';
import { registerViaApi, loginWithToken, createArticleViaApi, uniqueUser } from './helpers';

test.describe('Parcours 4 - Commentaires', () => {
  test("un lecteur commente l'article d'un autre auteur puis supprime son commentaire", async ({ page, request }) => {
    const author = await registerViaApi(request, uniqueUser('author'));
    const reader = await registerViaApi(request, uniqueUser('reader'));
    const article = await createArticleViaApi(request, author, `À commenter ${Date.now()}`);

    await loginWithToken(page, reader);
    await page.goto(`/article/${article.slug}`);
    await expect(page.getByRole('heading', { level: 1, name: article.title })).toBeVisible();

    // Ajout du commentaire
    const text = `Commentaire E2E ${Date.now()}`;
    await page.getByPlaceholder('Write a comment...').fill(text);
    await page.getByRole('button', { name: 'Post Comment' }).click();

    const comment = page.locator('app-article-comment').filter({ hasText: text });
    await expect(comment).toBeVisible();
    await expect(comment.locator('.comment-author').last()).toHaveText(reader.username);
    await expect(page.getByPlaceholder('Write a comment...')).toHaveValue(''); // champ vidé

    // Le commentaire persiste après rechargement
    await page.reload();
    await expect(comment).toBeVisible();

    // Suppression par son auteur
    await comment.locator('.mod-options .ion-trash-a').click();
    await expect(comment).toHaveCount(0);
  });

  test("on ne peut pas supprimer le commentaire de quelqu'un d'autre", async ({ page, request }) => {
    const author = await registerViaApi(request, uniqueUser('author'));
    const reader = await registerViaApi(request, uniqueUser('reader'));
    const article = await createArticleViaApi(request, author, `Commentaire protégé ${Date.now()}`);

    const text = `Commentaire de l'auteur ${Date.now()}`;
    const res = await request.post(`/api/articles/${article.slug}/comments`, {
      headers: { Authorization: `Token ${author.token}` },
      data: { comment: { body: text } },
    });
    expect(res.status()).toBe(201);

    await loginWithToken(page, reader);
    await page.goto(`/article/${article.slug}`);
    const comment = page.locator('app-article-comment').filter({ hasText: text });
    await expect(comment).toBeVisible();
    await expect(comment.locator('.mod-options')).toHaveCount(0);
  });

  test("un visiteur non connecté voit les commentaires mais pas le formulaire", async ({ page, request }) => {
    const author = await registerViaApi(request, uniqueUser('author'));
    const article = await createArticleViaApi(request, author, `Lecture publique ${Date.now()}`);

    await page.goto(`/article/${article.slug}`);
    await expect(page.getByRole('heading', { level: 1, name: article.title })).toBeVisible();
    await expect(page.getByPlaceholder('Write a comment...')).toHaveCount(0);
    await expect(page.getByText('to add comments on this article')).toBeVisible();
  });
});
