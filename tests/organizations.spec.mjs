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

test('free supplier delivers 300 EUR, payer verifies once and a visitor checks the public proof', async ({
  page,
  browser,
}) => {
  test.setTimeout(300000);
  const payer = await browser.newPage();
  const visitor = await browser.newPage();
  try {
    const post = async (target, path, data) => {
      const response = await target.request.post('http://localhost:3001' + path, {
        headers: { Origin: 'http://localhost:3001' },
        data,
      });
      expect(response.ok(), await response.text()).toBe(true);
      return response.json();
    };
    const contact = randomUUID() + '@example.test';
    const password = 'long-password-123';
    await post(payer, '/api/auth/register', { email: randomUUID() + '@example.test', password });
    await post(page, '/api/auth/register', { email: contact, password });
    await post(payer, '/__test__/pilot', {});
    await payer.goto('/?view=organizations');
    const { lot } = await royaltyFixture();
    await payer.getByLabel('Entreprise partenaire (nom ou SIREN)').fill('Maison Rive');
    await payer.getByLabel('Adresse du contact invité').fill(contact);
    await payer.getByLabel('Début de la période').fill('2026-09-01');
    await payer.getByLabel('Fin de la période').fill('2026-09-30');
    await payer.getByLabel('Référence du contrat').fill('C-1');
    await payer.getByLabel('Référence du produit').fill('SKU-A');
    await payer.getByLabel('Taux de redevance (%)').fill('3');
    await payer.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
    await payer.getByText('Vérifier les informations avant l’envoi').click();
    await payer.getByRole('button', { name: /Envoyer la demande de contrôle/ }).click();
    const link = await payer.getByLabel(/Lien d’invitation/).inputValue();
    await page.goto(link);
    await page.getByLabel('Nom de votre entreprise').fill('Maison Rive');
    await page.getByRole('button', { name: 'Accepter et ouvrir mon dossier' }).click();
    await page.getByRole('button', { name: 'Répondre à la demande' }).click();
    const calls = [];
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().includes('/api/'))
        calls.push({ path: new URL(req.url()).pathname, body: req.postData() });
    });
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
    await page.getByRole('button', { name: /Transmettre gratuitement/ }).click();
    await expect(page.getByRole('heading', { name: 'Réponse transmise' })).toBeVisible({
      timeout: 60000,
    });
    expect(calls.map((c) => c.path)).toEqual([
      '/api/circuits',
      '/api/prover/authorize',
      '/api/compile',
      '/api/prover/finish',
      '/api/proofs',
    ]);
    expect(JSON.stringify(calls)).not.toContain('netCents');
    await payer.reload();
    await expect(payer.getByText('3 disponibles · 1 réservé · 0 consommé')).toBeVisible();
    await payer.getByLabel('Filtrer par état').selectOption('awaitingVerification');
    await payer.getByRole('button', { name: 'Vérifier le résultat · 1 contrôle' }).click();
    await expect(payer.getByText('3 disponibles · 0 réservé · 1 consommé')).toBeVisible({
      timeout: 60000,
    });
    await expect(payer.getByLabel('Filtrer par état')).toHaveValue('verified');
    await expect(payer.getByText('Calcul vérifié sur les données déclarées')).toBeVisible();
    await payer.getByRole('button', { name: 'Accepter le montant' }).click();
    await expect(payer.getByText('Montant accepté')).toBeVisible();
    const download = payer.waitForEvent('download');
    await payer.getByRole('button', { name: 'Télécharger la preuve publique' }).click();
    const proof = await download;
    await visitor.goto('/?view=verify');
    await visitor.getByLabel('Fichier de preuve').setInputFiles(await proof.path());
    await visitor.getByRole('button', { name: 'Vérifier la preuve', exact: true }).click();
    await expect(visitor.getByText('Preuve valide', { exact: true })).toBeVisible({
      timeout: 60000,
    });
    await payer.reload();
    await expect(payer.getByText('3 disponibles · 0 réservé · 1 consommé')).toBeVisible();
  } finally {
    await payer.close();
    await visitor.close();
  }
});
