import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { waitForApiBudget } from './helpers/browser-budget.mjs';

test.beforeEach(async ({ request }) => waitForApiBudget(request));

test('a free account creates and opens its isolated organization workspace', async ({ page }) => {
  const suffix = randomUUID();
  await page.goto('/inscription');
  await page.getByLabel('Adresse e-mail').fill('organization-' + suffix + '@example.test');
  await page.getByLabel('Mot de passe', { exact: true }).fill('long-password-123');
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByRole('heading', { name: 'Votre abonnement' })).toBeVisible();
  await page.getByRole('button', { name: 'Espaces organisation' }).click();
  await expect(page.getByRole('heading', { name: 'Espaces organisation' })).toBeVisible();
  await page.getByText('Créer une organisation', { exact: true }).click();
  await page.getByLabel('Nom de l’organisation').fill('Entreprise de démonstration');
  await page.getByRole('button', { name: 'Créer l’espace' }).click();
  await expect(
    page.getByRole('heading', { name: 'Entreprise de démonstration · Administrateur' }),
  ).toBeVisible();
  await expect(page.getByText(/En attente d’un devis pilote/)).toBeVisible();
  await expect(page.getByText('Mon abonnement', { exact: true })).toBeVisible();
});
