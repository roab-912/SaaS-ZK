import { test, expect, vi } from 'vitest';
import Stripe from 'stripe';
import { createRepository } from '../../server/repository.mjs';
import { createOrganizationBilling } from '../../server/organization-billing.mjs';
import { loadConfig } from '../../server/config.mjs';
import { serverFixture } from '../helpers/server.mjs';

const base = {
  name: 'Annuel test',
  price: 'price_org',
  taxRate: 'txr_fixture',
  units: 3,
  seats: 1,
  modules: ['royalties', 'vat'],
};
const more = { ...base, name: 'Étendu test', price: 'price_more', units: 6, seats: 3 };
const env = {
  BILLING_MODE: 'stripe',
  STRIPE_SECRET_KEY: 'sk_test_fixture',
  STRIPE_WEBHOOK_SECRET: 'whsec_fixture',
  STRIPE_PRICE_ESSENTIAL: 'price_individual',
  STRIPE_ORGANIZATION_PLANS: JSON.stringify([base, more]),
};
const profile = {
  name: 'Entreprise test',
  email: 'compta@example.test',
  line1: '1 rue du Test',
  postalCode: '75000',
  city: 'Paris',
  country: 'FR',
  vatId: 'FR12345678901',
};
const year = 365 * 86400;
const day = (ms) => new Date(ms).toISOString().slice(0, 10);

async function fixture() {
  const customer = 'cus_organization';
  const client = { id: customer, livemode: false };
  const item = {
    id: 'si_main',
    quantity: 1,
    price: { id: base.price, currency: 'eur' },
    current_period_start: Math.floor(Date.now() / 1000) - 10,
  };
  item.current_period_end = item.current_period_start + year;
  const sub = {
    id: 'sub_annual',
    customer,
    livemode: false,
    items: { data: [item] },
    status: 'active',
    latest_invoice: { status: 'paid' },
  };
  const list = [];
  let session;
  const stripe = {
    webhooks: new Stripe(env.STRIPE_SECRET_KEY).webhooks,
    customers: { create: vi.fn(async () => client), update: vi.fn(async () => client) },
    prices: {
      retrieve: vi.fn(async (id) => ({
        id,
        livemode: false,
        active: true,
        billing_scheme: 'per_unit',
        unit_amount: id === base.price ? 10000 : 20000,
        currency: 'eur',
        recurring: { interval: 'year', interval_count: 1, usage_type: 'licensed' },
      })),
    },
    subscriptions: {
      list: vi.fn(async () => ({ data: list })),
      update: vi.fn(async (id, options) => {
        if (options.items) item.price.id = options.items[0].price;
        else sub.cancel_at_period_end = options.cancel_at_period_end;
        return sub;
      }),
    },
    invoices: {
      createPreview: vi.fn(async ({ subscription, subscription_details }) => {
        const multiplier = subscription
          ? 0.25
          : subscription_details.items[0].price === base.price
            ? 1
            : 2;
        return {
          total: 12000 * multiplier,
          amount_due: 12000 * multiplier,
          currency: 'eur',
          total_taxes: [{ amount: 2000 * multiplier }],
        };
      }),
      list: vi.fn(async () => ({
        data: list.length
          ? [
              {
                customer,
                livemode: false,
                number: 'T1',
                status: 'paid',
                currency: 'eur',
                total: 12000,
                created: item.current_period_start,
                hosted_invoice_url: 'https://invoice.stripe.com/i/test',
              },
            ]
          : [],
      })),
    },
    checkout: {
      sessions: {
        create: vi.fn(async (params) => {
          sub.metadata = params.subscription_data.metadata;
          session = {
            id: 'cs_test_org',
            customer,
            metadata: params.metadata,
            livemode: false,
            status: 'open',
            url: 'https://checkout.stripe.com/c/pay/cs_test_org',
          };
          return session;
        }),
        retrieve: vi.fn(async () => session),
        expire: vi.fn(async () => {
          session.status = 'expired';
        }),
      },
    },
  };
  const f = await serverFixture({ env, stripeClient: stripe });
  const repo = createRepository(f.db);
  const admin = await f.account(),
    second = await f.account('admin2@example.test'),
    manager = await f.account('manager@example.test');
  const owner = admin.user.id;
  const org = repo.createOrganization('Clair organisation', owner).id;
  repo.setMember(org, second.user.id, 'admin');
  repo.setMember(org, manager.user.id, 'manager');
  const api = async (action, body, actor = admin, status = 200) => {
    const res = await f.request(
      '/organizations/' + org + '/billing' + (action ? '/' + action : ''),
      { cookie: actor.cookie, body },
    );
    const result = await res.json();
    expect(res.status, JSON.stringify(result)).toBe(status);
    return result;
  };
  const webhook = async (type = 'invoice.paid', status = 200, livemode = false) => {
    const payload = JSON.stringify({
      id: 'evt_repeat',
      type,
      livemode,
      data: { object: { livemode, customer, status: 'stale' } },
    });
    const signature = stripe.webhooks.generateTestHeaderString({
      payload,
      secret: env.STRIPE_WEBHOOK_SECRET,
    });
    const response = await f.request('/billing/webhook', {
      body: payload,
      headers: { 'stripe-signature': signature },
    });
    expect(response.status).toBe(status);
  };
  const begin = async () => {
    await api('profile', profile);
    const quote = await api('preview', { price: base.price });
    await api('confirm', { token: quote.token });
    return quote;
  };
  const pay = () => {
    session.status = 'complete';
    session.subscription = sub.id;
    list.push(sub);
  };
  const workspace = (now) => repo.organizationWorkspace(org, owner, now);
  const draft = (partner, contact = 'partner@private.test') =>
    repo.createControlDraft(
      org,
      owner,
      {
        partner,
        contact,
        module: 'royalties',
        periodStart: '2025-01-01',
        periodEnd: '2025-02-01',
        dueDate: day(Date.now() + 8640000000),
      },
      Date.now(),
    ).id;
  const send = (id) => repo.transitionControl(org, id, 'sent', Date.now());
  return {
    ...f,
    org,
    repo,
    owner,
    admin,
    second,
    manager,
    stripe,
    item,
    sub,
    api,
    webhook,
    begin,
    pay,
    workspace,
    draft,
    send,
  };
}

test('annual pricing is explicit, test only, bounded and separate from personal prices', () => {
  expect(loadConfig({}, {}).organizationPlans).toEqual([]);
  for (const entry of [
    { ...base, price: env.STRIPE_PRICE_ESSENTIAL },
    { ...base, seats: 0 },
    { ...base, modules: ['other'] },
    { ...base, taxRate: undefined },
  ]) {
    expect(() =>
      loadConfig({}, { ...env, STRIPE_ORGANIZATION_PLANS: JSON.stringify([entry]) }),
    ).toThrow();
  }
  expect(() =>
    loadConfig({}, { ...env, STRIPE_SECRET_KEY: 'sk_live_fixture', ALLOW_LIVE_PAYMENTS: 'true' }),
  ).toThrow(/test/);
});

test('server permission, two admins, stale amounts, test checkout isolation and repeated returns', async () => {
  const f = await fixture();
  try {
    const { api, manager, second, admin, org, repo, stripe, owner } = f;
    for (const action of ['', 'profile', 'preview', 'confirm', 'renewal', 'abandon'])
      await api(action, action ? {} : undefined, manager, 403);
    const other = repo.createOrganization('Autre', manager.user.id).id;
    expect(
      (await f.request('/organizations/' + other + '/billing', { cookie: admin.cookie })).status,
    ).toBe(404);
    await api('profile', { ...profile, privateKey: 'blocked' }, admin, 400);
    await api('profile', profile);
    expect(stripe.customers.create).toHaveBeenCalledWith(
      expect.objectContaining({
        email: profile.email,
        metadata: { organizationId: org },
        tax_id_data: [{ type: 'eu_vat', value: profile.vatId }],
      }),
      expect.objectContaining({ idempotencyKey: 'clair-org-customer-' + org }),
    );
    await api('preview', { price: env.STRIPE_PRICE_ESSENTIAL }, admin, 409);
    const offer = await api('preview', { price: base.price });
    expect(offer.annual).toEqual({ tax: 2000, total: 12000, due: 12000 });
    await api('confirm', { token: offer.token }, second, 409);
    stripe.invoices.createPreview.mockResolvedValueOnce({
      currency: 'eur',
      total: 13000,
      amount_due: 13000,
    });
    await api('confirm', { token: offer.token }, admin, 409);
    expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
    const q = await api('preview', { price: base.price });
    const { checkout } = await api('confirm', { token: q.token });
    expect(checkout).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    await api('confirm', { token: q.token });
    expect((await api('', undefined, second)).checkout).toBe(checkout);
    await api('preview', { price: more.price }, second, 409);
    expect(stripe.checkout.sessions.create).toHaveBeenCalledTimes(1);
    expect(stripe.checkout.sessions.create.mock.calls[0][0].line_items).toEqual([
      { price: base.price, quantity: 1, tax_rates: [base.taxRate] },
    ]);
    expect(f.workspace().periods).toEqual([]);
    f.pay();
    await api('');
    await api('confirm', { token: q.token });
    await api('preview', { price: base.price }, second, 409);
    expect(f.workspace().periods).toHaveLength(1);
    expect(repo.userById(owner).customer).toBeNull();
    expect(f.workspace().periods[0].current).toBe(true);
    expect(JSON.stringify(repo.organizationWorkspace(org, manager.user.id))).not.toContain(
      profile.email,
    );
    expect((await api('')).invoices[0].number).toBe('T1');
  } finally {
    await f.close();
  }
});
test('signed out-of-order webhooks converge, preserve the pilot and never reopen it on non-payment', async () => {
  const f = await fixture();
  try {
    const { api, repo, org, owner, workspace, webhook, stripe, sub } = f;
    const now = Date.now();
    const pilot = repo.grantPilot(
      org,
      {
        quote: 'Devis',
        starts: '2025-01-01',
        ends: day(now + 8640000000),
        modules: base.modules,
        units: 2,
        seats: 1,
      },
      owner,
      now,
    );
    repo.activatePilot(org, pilot, owner, now);
    const old = f.draft('PARTENAIRE-PRIVE');
    f.send(old);
    await f.begin();
    await webhook('checkout.session.completed');
    expect(workspace().periods[0]).toMatchObject({ current: true, reserved: 1 });
    f.pay();
    sub.status = 'incomplete';
    await webhook('invoice.payment_failed');
    expect(workspace().periods[0].current).toBe(true);
    sub.status = 'active';
    await webhook('invoice.paid', 400, true);
    expect(workspace().periods).toHaveLength(1);
    await webhook();
    await webhook();
    await webhook('customer.subscription.deleted');
    expect(workspace().periods).toHaveLength(2);
    const active = () => workspace().periods.find((p) => p.current);
    const previous = () => workspace().periods.find((p) => p.id === pilot);
    expect(active()).toMatchObject({ annual: true, available: 3, reserved: 0 });
    expect(previous()).toMatchObject({ current: false, reserved: 1 });
    const a = f.draft('NEW-PARTNER');
    f.send(a);
    f.send(f.draft('NEW-PARTNER', 'other@private.test'));
    expect(active()).toMatchObject({ partners: 1, reserved: 2, available: 1 });
    const blocked = f.draft('OTHER-PARTNER');
    expect(() => f.send(blocked)).toThrow('partenaires');
    sub.status = 'past_due';
    await webhook('invoice.paid');
    expect(active()).toBeUndefined();
    expect(() => f.send(blocked)).toThrow('indisponible');
    for (const action of [
      'accepted',
      'delivered',
      'verificationSucceeded',
      'verificationSucceeded',
    ])
      repo.transitionControl(org, old, action, Date.now());
    expect(previous()).toMatchObject({ reserved: 0, consumed: 1 });
    expect(workspace().periods.find((p) => p.annual).consumed).toBe(0);
    sub.status = 'active';
    await webhook('invoice.payment_failed');
    expect(active().reserved).toBe(2);
    const calls = JSON.stringify(
      [
        stripe.checkout.sessions,
        stripe.invoices,
        stripe.customers,
        stripe.prices,
        stripe.subscriptions,
      ].flatMap((resource) => Object.values(resource).flatMap((method) => method.mock.calls)),
    );
    for (const marker of [
      'PARTENAIRE-PRIVE',
      'private.test',
      'NEW-PARTNER',
      'privateKey',
      'vatManifest',
      'blinding',
      'netCents',
      'royaltyManifest',
      'documentId',
      'partnerId',
      'productReference',
      'requestContext',
      'witness',
      'proofHash',
      '<Invoice',
    ])
      expect(calls).not.toContain(marker);
    await api('renewal', { cancel: true });
    expect(active()).toBeDefined();
    expect(workspace(f.item.current_period_end * 1000).periods.some((p) => p.current)).toBe(false);
    sub.status = 'canceled';
    await webhook();
    expect(active()).toBeUndefined();
    expect(() => repo.activatePilot(org, pilot, owner, now)).toThrow();
    expect(() => f.draft('X')).toThrow('indisponible');
  } finally {
    await f.close();
  }
});

test('tier changes require fresh financial approval, keep usage and only renew once at the exact boundary', async () => {
  const f = await fixture();
  try {
    const { api, workspace, item, webhook, stripe, sub } = f;
    // Renew in one hour, while all four invitations are still within their deadlines.
    item.current_period_end = Math.floor(Date.now() / 1000) + 3600;
    item.current_period_start = item.current_period_end - year;
    await f.begin();
    f.pay();
    await webhook();
    const current = () => workspace().periods.find((p) => p.current);
    const first = current().id;
    const q = await api('preview', { price: more.price });
    await api('confirm', { token: q.token }, f.manager, 403);
    expect(q).toMatchObject({ change: true, invoice: { due: 3000 }, annual: { total: 24000 } });
    await api('confirm', { token: q.token });
    await api('confirm', { token: q.token });
    expect(stripe.subscriptions.update).toHaveBeenCalledTimes(1);
    const data = stripe.subscriptions.update.mock.calls[0][1];
    expect(data.payment_behavior).toBe('pending_if_incomplete');
    expect(data.proration_date).toBe(
      stripe.invoices.createPreview.mock.calls.at(-1)[0].subscription_details.proration_date,
    );
    expect(current()).toMatchObject({ id: first, units: 6, seats: 3 });
    for (const name of ['A', 'B', 'B', 'B']) f.send(f.draft(name));
    const lower = await api('preview', { price: base.price });
    await api('confirm', { token: lower.token });
    expect(current()).toMatchObject({
      id: first,
      reserved: 4,
      available: 0,
      units: 3,
      partners: 2,
    });
    expect(() => f.send(f.draft('A'))).toThrow('épuisée');
    item.price.id = more.price;
    await webhook();
    expect(current()).toBeUndefined();
    item.price.id = base.price;
    await webhook();
    expect(current().id).toBe(first);
    item.current_period_start = item.current_period_end;
    item.current_period_end += year;
    const boundary = item.current_period_start * 1000;
    sub.latest_invoice = { status: 'open' };
    await webhook();
    expect(workspace(boundary - 1).periods.find((p) => p.current)?.id).toBe(first);
    expect(workspace(boundary).periods.some((p) => p.current)).toBe(false);
    sub.latest_invoice.status = 'paid';
    await webhook();
    await webhook();
    const next = workspace(boundary).periods;
    expect(workspace(boundary - 1).periods.find((p) => p.current)?.id).toBe(first);
    expect(next).toHaveLength(2);
    expect(next.find((p) => p.current)).toMatchObject({
      units: 3,
      available: 3,
      partners: 0,
      reserved: 0,
    });
    expect(next.find((p) => p.id === first)).toMatchObject({ reserved: 4, available: 0 });
  } finally {
    await f.close();
  }
});

test('an unpaid upgrade cannot grant units, even if a late webhook replays a previous success', async () => {
  const f = await fixture();
  try {
    await f.begin();
    f.pay();
    await f.webhook();
    const active = () => f.workspace().periods.find((p) => p.current);
    const quote = await f.api('preview', { price: more.price });
    f.stripe.subscriptions.update.mockImplementationOnce(async () => {
      f.sub.pending_update = { expires_at: Math.floor(Date.now() / 1000) + 3600 };
      f.sub.latest_invoice = { status: 'open' };
      return f.sub;
    });
    await f.api('confirm', { token: quote.token });
    await f.webhook('invoice.paid');
    expect(active().units).toBe(base.units);
    expect((await f.api('')).waiting).toBe(true);
    await f.api('preview', { price: more.price }, f.second, 409);
    f.sub.pending_update = null;
    f.sub.latest_invoice.status = 'paid';
    f.item.price.id = more.price;
    await f.webhook('invoice.payment_failed');
    expect(active().units).toBe(more.units);
    expect(f.workspace().periods).toHaveLength(1);
    f.sub.status = 'unpaid';
    await f.webhook();
    expect(active()).toBeUndefined();
  } finally {
    await f.close();
  }
});

test('rejects monthly pricing, mixed customers and invoice links outside Stripe', async () => {
  const f = await fixture();
  try {
    await f.api('profile', profile);
    f.stripe.prices.retrieve.mockResolvedValueOnce({
      id: base.price,
      active: true,
      livemode: false,
      recurring: { interval: 'month' },
    });
    await f.api('preview', { price: base.price }, f.admin, 409);
    expect(f.stripe.checkout.sessions.create).not.toHaveBeenCalled();
    const q = await f.api('preview', { price: base.price });
    f.stripe.checkout.sessions.create.mockRejectedValueOnce({
      type: 'StripeInvalidRequestError',
      statusCode: 400,
    });
    await f.api('confirm', { token: q.token }, f.admin, 409);
    expect((await f.api('')).canChoose).toBe(true);
    for (const invoice of [
      { customer: 'another' },
      { customer: f.sub.customer, hosted_invoice_url: 'https://example.test/' },
    ]) {
      f.stripe.invoices.list.mockResolvedValueOnce({ data: [{ ...invoice, livemode: false }] });
      await f.api('', undefined, f.admin, 409);
    }
    expect((await f.request('/billing/webhook', { body: { type: 'invoice.paid' } })).status).toBe(
      400,
    );
    expect(f.workspace().periods).toHaveLength(0);
  } finally {
    await f.close();
  }
});

test('cross-process lock, lost checkout response, expiration and safe retry', async () => {
  const f = await fixture();
  try {
    const { api, repo, stripe, owner, org } = f;
    await api('profile', profile);
    const q = await api('preview', { price: base.price });
    const service = createOrganizationBilling({ stripe, repo, config: f.config });
    const other = createOrganizationBilling({
      stripe,
      repo: createRepository(f.db),
      config: f.config,
    });
    const stalled = Promise.withResolvers();
    stripe.checkout.sessions.create.mockImplementationOnce(async () => {
      await stalled.promise;
      throw Error('timeout');
    });
    const sending = service.run(org, owner, 'confirm', { token: q.token });
    await vi.waitFor(() => expect(stripe.checkout.sessions.create).toHaveBeenCalledOnce());
    await expect(
      other.run(org, f.second.user.id, 'preview', { price: more.price }),
    ).rejects.toMatchObject({ status: 409 });
    stalled.resolve();
    await expect(sending).rejects.toMatchObject({ status: 502 });
    expect((await api('')).retry).toBe(q.token);
    const delayed = createOrganizationBilling({
      stripe,
      repo,
      config: f.config,
      now: () => Date.now() + 86400000,
    });
    expect(await delayed.run(org, owner, 'state')).toMatchObject({
      retry: null,
      needsReview: true,
    });
    await expect(delayed.run(org, owner, 'confirm', { token: q.token })).rejects.toMatchObject({
      status: 409,
    });
    expect(stripe.checkout.sessions.create).toHaveBeenCalledOnce();
    await api('confirm', { token: q.token });
    const calls = stripe.checkout.sessions.create.mock.calls;
    expect(calls[0]).toEqual(calls[1]);
    await api('abandon', {});
    expect((await api('')).canChoose).toBe(true);
    const stale = await api('preview', { price: base.price });
    const late = createOrganizationBilling({
      stripe,
      repo,
      config: f.config,
      now: () => stale.expires + 1,
    });
    await expect(late.run(org, owner, 'confirm', { token: stale.token })).rejects.toMatchObject({
      status: 409,
    });
    expect(f.workspace().periods).toHaveLength(0);
  } finally {
    await f.close();
  }
});
