import { ublFixture } from './helpers/ubl.mjs';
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
  await page.getByRole('button', { name: 'Mon compte', exact: true }).click();
  await expect(page.getByText('Mon abonnement', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Forfait annuel et factures' }).click();
  await expect(page.getByText(/tarifs annuels ne sont pas encore configurés/)).toBeVisible();
});

test('annual subscription on mobile previews tax and returns to the right organization without loading Stripe in the proof workspace', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const post = async (path, data) => {
    const r = await page.request.post('/api/' + path, {
      headers: { Origin: 'http://localhost:3001' },
      data,
    });
    expect(r.ok()).toBe(true);
    return r.json();
  };
  await post('auth/register', {
    email: randomUUID() + '@example.test',
    password: 'long-password-123',
  });
  await post('organizations', { name: 'Autre espace' });
  const org = await post('organizations', { name: 'Studio Clair' });
  const returnUrl = '/?view=organizations&org=' + org.id + '&payment=return';
  const checkout = 'https://checkout.stripe.com/c/pay/cs_test_fixture';
  const offer = {
    price: 'price_test',
    name: 'Atelier',
    units: 3,
    seats: 2,
    modules: ['royalties', 'vat'],
  };
  const profile = {
    name: org.name,
    line1: '1 rue du Test',
    postalCode: '75000',
    city: 'Paris',
    country: 'FR',
    email: 'compta@example.test',
  };
  const calls = [];
  let paid = false;
  await page.route('**/api/organizations/' + org.id + '/billing**', async (route) => {
    const path = new URL(route.request().url()).pathname.split('/').at(-1);
    const body = route.request().postDataJSON();
    calls.push(path);
    const json = (data) => route.fulfill({ json: data, headers: { 'X-Clair-Protocol': '5' } });
    if (path === 'preview') {
      expect(body).toEqual({ price: offer.price });
      return json({
        token: 'single-use',
        offer,
        currency: 'eur',
        annual: { total: 12000, tax: 2000 },
        invoice: { due: 12000, tax: 2000 },
        expires: Date.now() + 300000,
      });
    }
    if (path === 'confirm') {
      expect(body).toEqual({ token: 'single-use' });
      return json({ checkout });
    }
    return json({
      enabled: true,
      profile,
      plans: [offer],
      canChoose: !paid,
      subscription: paid
        ? { status: 'active', active: true, offer, end: Date.now() + 8640000000 }
        : null,
      invoices: paid
        ? [
            {
              number: 'T1',
              at: Date.now(),
              total: 12000,
              currency: 'eur',
              status: 'paid',
              url: 'https://invoice.stripe.com/i/test',
            },
          ]
        : [],
    });
  });
  await page.route(checkout, async (route) => {
    paid = true;
    await route.fulfill({
      status: 302,
      headers: { location: 'http://localhost:3001' + returnUrl },
    });
  });
  await page.goto('/?view=organizations');
  await page.getByLabel('Organisation active').selectOption(org.id);
  await page.getByRole('button', { name: 'Forfait annuel et factures' }).press('Enter');
  await page.getByRole('button', { name: 'Voir le tarif · Atelier' }).click();
  await expect(page.getByText('Dont taxes annuelles')).toBeVisible();
  expect(calls).toEqual(['billing', 'preview']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'test-results/annual-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Confirmer et ouvrir Stripe test' }).press('Enter');
  await expect(page.getByRole('link', { name: 'Voir la facture' })).toBeVisible();
  await expect(page.getByLabel('Organisation active')).toHaveValue(org.id);
  expect(calls).toEqual(['billing', 'preview', 'confirm', 'billing']);
  await expect(page.locator('script[src*="stripe.com"]')).toHaveCount(0);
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

test('free supplier delivers 300 EUR and signed VAT, payer verifies once per request and a visitor checks both proofs', async ({
  page,
  browser,
}) => {
  test.setTimeout(420000);
  page.setDefaultTimeout(20000);
  const payer = await browser.newPage();
  const visitor = await browser.newPage();
  payer.setDefaultTimeout(20000);
  visitor.setDefaultTimeout(20000);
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
    const vat = await ublFixture(2, true);
    await post(payer, '/__test__/pilot', { issuer: vat.issuers[0] });
    await payer.goto('/');
    await payer.getByRole('button', { name: /Redevances sur ventes/ }).click();
    const { lot } = await royaltyFixture();
    // Observe the three clients without retaining raw requests, cookies or proof bytes.
    const markers = [
      'inv-1',
      'cn-1',
      'SKU-B',
      'FR11111111111',
      'Client de démonstration',
      'DEMO-COMMANDE',
      '<cbc:',
      '<cac:',
      vat.batch.blinding,
      Buffer.from(vat.files[0].bytes).toString('base64').slice(0, 64),
      '"netCents":',
      '"witness":',
      '"documentId":',
      '"privateKey":',
      '"lines":',
      '"invoices":',
      '"documents":',
    ];
    const disclosures = new Set();
    for (const client of [payer, page, visitor]) {
      client.on('request', (req) => {
        const url = new URL(req.url());
        const text = url.pathname + url.search + (req.postData() ?? '');
        if (url.hostname === 'checkout.stripe.com' || url.hostname === 'api.stripe.com')
          disclosures.add('Stripe');
        for (const [index, marker] of markers.entries())
          if (text.includes(marker)) disclosures.add(index);
      });
    }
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
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(link);
    await page.getByLabel('Nom de votre entreprise').fill('Maison Rive');
    await page.getByRole('button', { name: 'Accepter et ouvrir mon dossier' }).click();
    await expect(page.getByText('Contrôle pris en charge par Atelier Clair')).toBeVisible();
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
    await expect(page.getByText(/estimer les ventes nettes/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await page.getByRole('button', { name: /Transmettre ma réponse/ }).click();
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
    await payer.getByRole('button', { name: 'Aperçu avant partage' }).click();
    await expect(payer.getByLabel('Résultat du contrôle')).toContainText('300');
    await expect(payer.getByLabel('Résultat du contrôle')).not.toContainText(contact);
    const refDownload = payer.waitForEvent('download');
    await payer.getByRole('button', { name: 'Télécharger la référence de la demande' }).click();
    const reference = await refDownload;
    const download = payer.waitForEvent('download');
    await payer.getByRole('button', { name: 'Télécharger la preuve publique' }).click();
    const proof = await download;
    await visitor.setViewportSize({ width: 390, height: 844 });
    await visitor.goto('/?view=verify');
    await visitor.getByLabel('Fichier de preuve').setInputFiles(await proof.path());
    await visitor.getByRole('button', { name: 'Vérifier la preuve', exact: true }).click();
    await expect(visitor.getByText('Preuve valide', { exact: true })).toBeVisible({
      timeout: 60000,
    });
    await expect(visitor.getByLabel('Résultat du contrôle')).toContainText(
      'Concordance non évaluée',
    );
    await expect(visitor.getByLabel('Résultat du contrôle')).toContainText('Données déclarées');
    await visitor.getByLabel('Référence de la demande').setInputFiles(await reference.path());
    await expect(visitor.getByText('Preuve valide', { exact: true })).toHaveCount(0);
    await visitor.getByRole('button', { name: 'Vérifier la preuve', exact: true }).click();
    await expect(visitor.getByLabel('Résultat du contrôle')).toContainText(
      'correspond à la demande attendue',
      { timeout: 60000 },
    );
    await payer.reload();
    await expect(payer.getByText('3 disponibles · 0 réservé · 1 consommé')).toBeVisible();
    await waitForApiBudget(page.request, 65);
    await payer.goto('/');
    await payer.getByRole('button', { name: /TVA facturée/ }).press('Enter');
    const form = payer.getByRole('form', { name: 'Préparer un contrôle' });
    await expect(form.getByLabel('Quel contrôle souhaitez-vous demander ?')).toHaveValue('vat');
    await form.getByLabel('Entreprise partenaire (nom ou SIREN)').fill(vat.manifest.companyId);
    await form.getByLabel('Adresse du contact invité').fill(contact);
    await form.getByLabel('Début de la période').fill(vat.manifest.periodStart);
    await form.getByLabel('Fin de la période').fill(vat.manifest.periodEnd);
    await form.getByLabel('Source attendue').selectOption(vat.manifest.issuerId);
    await form.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
    await payer.getByText('Vérifier les informations avant l’envoi').click();
    await payer.getByRole('button', { name: /Envoyer la demande de contrôle/ }).click();
    const vatLink = await payer.getByLabel(/Lien d’invitation/).inputValue();
    await page.goto('/espace-personnel');
    await page.goto(vatLink);
    await page.getByLabel('Nom de votre entreprise').fill(vat.manifest.companyId);
    await page.getByRole('button', { name: 'Accepter et ouvrir mon dossier' }).press('Enter');
    await expect(page.getByRole('heading', { name: 'TVA facturée' })).toBeVisible();
    await expect(page.getByText('Contrôle pris en charge par Atelier Clair')).toBeVisible();
    const input = page.getByLabel('Reprendre avec un lot préparé');
    await input.setInputFiles({
      name: 'incorrect.clair',
      mimeType: 'application/json',
      buffer: Buffer.from('{}'),
    });
    await expect(page.getByRole('alert')).toContainText('lot de factures signé');
    await input.setInputFiles({
      name: 'cloture.clair',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(vat.batch)),
    });
    await page.getByRole('button', { name: 'Calculer ma réponse' }).press('Enter');
    await expect(page.getByRole('heading', { name: 'Votre réponse est prête' })).toBeVisible({
      timeout: 150000,
    });
    await expect(page.getByText('TVA des ventes', { exact: true })).toBeVisible();
    await expect(page.getByText('TVA des avoirs', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await page.getByRole('button', { name: 'Transmettre ma réponse' }).press('Enter');
    await expect(page.getByRole('heading', { name: 'Réponse transmise' })).toBeVisible({
      timeout: 60000,
    });
    const transmitted = JSON.stringify(calls);
    for (const text of ['netCents', '<Invoice', vat.batch.blinding, '/api/billing'])
      expect(transmitted).not.toContain(text);
    expect(await (await page.request.get('/api/circuits')).json()).toEqual([]);
    expect(await (await page.request.get('/api/proofs')).json()).toEqual([]);
    await payer.reload();
    await expect(payer.getByText('2 disponibles · 1 réservé · 1 consommé')).toBeVisible();
    await payer.getByRole('button', { name: 'Vérifier le résultat · 1 contrôle' }).click();
    await expect(payer.getByText('2 disponibles · 0 réservé · 2 consommés')).toBeVisible({
      timeout: 60000,
    });
    await expect(payer.getByText(/Calcul vérifié sur les données signées/)).toBeVisible();
    await payer.getByLabel('Filtrer par partenaire').fill(vat.manifest.companyId);
    const vatDownload = payer.waitForEvent('download');
    await payer.getByRole('button', { name: 'Télécharger la preuve publique' }).click();
    await visitor.reload();
    const vatPath = await (await vatDownload).path();
    await visitor.getByLabel('Fichier de preuve').setInputFiles(vatPath);
    await visitor.getByRole('button', { name: 'Vérifier la preuve', exact: true }).click();
    await expect(visitor.getByText('Preuve valide', { exact: true })).toBeVisible({
      timeout: 60000,
    });
    await expect(visitor.getByLabel('Résultat du contrôle')).toContainText(
      'Signature valide · clé approuvée',
    );
    await expect(visitor.getByLabel('Résultat du contrôle')).toContainText(
      'Concordance non évaluée',
    );
    expect(await visitor.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await visitor.screenshot({ path: 'test-results/public-vat-mobile.png', fullPage: true });
    await payer.goto('/?view=verify');
    await payer.getByLabel('Fichier de preuve').setInputFiles(vatPath);
    await payer.getByRole('button', { name: 'Vérifier la preuve', exact: true }).click();
    await expect(payer.getByText('Preuve valide', { exact: true })).toBeVisible({ timeout: 60000 });
    await payer.goto('/?view=organizations');
    await expect(payer.getByText('2 disponibles · 0 réservé · 2 consommés')).toBeVisible();
    expect([...disclosures]).toEqual([]);
  } finally {
    await payer.close();
    await visitor.close();
  }
});
