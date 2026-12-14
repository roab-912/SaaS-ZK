import { royaltyFixture } from './helpers/royalties.mjs';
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

test('an invited supplier creates a free account and opens the requested dossier directly', async ({
  page,
}) => {
  const id = 'a'.repeat(32),
    secret = 'b'.repeat(64);
  let user = null;
  const request = {
    id,
    state: 'invited',
    organization: 'Atelier Clair',
    question: 'Quel montant de redevances est dû sur la période ?',
    module: 'royalties',
    version: 1,
    moduleTitle: 'Redevances sur ventes',
    partner: 'Maison Rive',
    contact: 'supplier@example.test',
    periodStart: '2026-01-01',
    periodEnd: '2026-03-31',
    dueDate: '2026-04-15',
    free: true,
    importGuide: 'Préparez les ventes et les avoirs par référence pour la période demandée.',
    requiredDocuments: ['Relevé de ventes'],
    publicFields: ['currency', 'netRoyaltyCents'],
    sourceMode: 'declared',
    issuer: null,
    parameters: {
      currency: 'EUR',
      contractId: 'LIC-42',
      contractVersion: '1',
      productReference: 'SKU-9',
      rateBps: 850,
    },
    revision: 1,
    contextHash: 'c'.repeat(64),
  };
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api', '');
    const json = (body, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'X-Clair-Protocol': '5' },
        body: JSON.stringify(body),
      });
    if (path === '/session')
      return json({
        user,
        billingMode: 'demo',
        paymentEnvironment: 'demo',
        plans: [],
        usage: null,
      });
    if (path === '/circuits' || path === '/proofs' || path === '/organizations') return json([]);
    if (path === '/invitations/preview') return json(request);
    if (path === '/auth/register') {
      user = { id: 'supplier-1', email: 'supplier@example.test', active: false, admin: false };
      return json({ user }, 201);
    }
    if (path === `/invitations/${id}/accept`) return json({ ...request, state: 'inProgress' });
    if (path === '/received-requests')
      return json([
        {
          id: 'request-1',
          invitation_id: id,
          organization: 'Atelier Clair',
          partner: 'Maison Rive',
          moduleTitle: 'Redevances sur ventes',
          state: 'inProgress',
          period_start: '2026-01-01',
          period_end: '2026-03-31',
          due_date: '2026-04-15',
          required_documents: ['Relevé de ventes'],
        },
      ]);
    return json({});
  });

  await page.goto(`/invitation#${id}.${secret}`);
  await expect(page.getByRole('heading', { name: 'Votre demande de contrôle' })).toBeVisible();
  await expect(page.getByText('RÉPONSE GRATUITE')).toBeVisible();
  await page.getByRole('button', { name: 'Créer un compte gratuit' }).click();
  await page.getByLabel('Adresse e-mail').fill('supplier@example.test');
  await page.getByLabel('Mot de passe', { exact: true }).fill('long-password-123');
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await page.getByLabel('Nom de votre entreprise').fill('Maison Rive');
  await page.getByRole('button', { name: 'Accepter et ouvrir mon dossier' }).click();
  await expect(page.getByRole('heading', { name: 'Demandes reçues' })).toBeVisible();
  await expect(page.getByText(/Atelier Clair.*Maison Rive/)).toBeVisible();
});

test('free supplier restores a royalty lot and verifies a 300 EUR proof in Chromium', async ({
  page,
}) => {
  const account = await page.request.post('/api/auth/register', {
    headers: { Origin: 'http://localhost:3001' },
    data: { email: 'royalty-' + randomUUID() + '@example.test', password: 'long-password-123' },
  });
  expect(account.ok()).toBe(true);
  const { lot, circuit } = await royaltyFixture();
  const c = circuit.royalties.requestContext;
  const calls = [];
  page.on('request', (req) => {
    if (req.method() === 'POST' && req.url().includes('/api/'))
      calls.push({ path: new URL(req.url()).pathname, body: req.postData() });
  });
  await page.route('**/api/received-requests', (route) =>
    route.fulfill({
      json: [
        {
          id: c.requestId,
          org_id: c.organizationId,
          revision: c.revision,
          context_hash: circuit.royalties.requestContextHash,
          module: c.moduleId,
          version: c.moduleVersion,
          state: 'inProgress',
          organization: 'Atelier Clair',
          partner: c.partnerId,
          period_start: c.periodStart,
          period_end: c.periodEnd,
          due_date: c.dueDate,
          parameters: c.parameters,
          source_mode: 'declared',
        },
      ],
      headers: { 'X-Clair-Protocol': '5' },
    }),
  );
  await page.goto('/?view=royalty-authority&request=' + c.requestId);
  await page.getByLabel('Reprendre avec un lot préparé').setInputFiles({
    name: 'archive.clair',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(lot)),
  });
  await page.getByRole('button', { name: 'Calculer ma réponse' }).click();
  await expect(page.getByRole('heading', { name: 'Votre réponse est prête' })).toBeVisible({
    timeout: 150000,
  });
  await expect(page.getByText(/300,00/)).toBeVisible();
  await page.getByRole('button', { name: 'Vérifier ma preuve' }).click();
  await page.getByRole('button', { name: 'Vérifier la preuve', exact: true }).click();
  await expect(page.getByText('Preuve valide', { exact: true })).toBeVisible({ timeout: 60000 });
  expect(calls.map((call) => call.path)).toEqual(['/api/compile', '/api/compile']);
  expect(JSON.stringify(calls)).not.toContain('netCents');
});
