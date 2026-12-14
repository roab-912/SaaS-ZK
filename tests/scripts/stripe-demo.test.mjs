import { expect, test, vi } from 'vitest';
import { provision, testConfig } from '../../scripts/stripe-demo.mjs';
import { attachListener } from '../../scripts/demo-clair.mjs';

const env = [
  'BILLING_MODE=stripe',
  'STRIPE_SECRET_KEY=sk_test_example',
  'STRIPE_PUBLISHABLE_KEY=pk_test_example',
  'STRIPE_PRICE_ESSENTIAL=price_example',
  'STRIPE_WEBHOOK_SECRET=whsec_example',
].join('\r\n');

function sandbox() {
  const tariffs = [],
    rates = [];
  return {
    tariffs,
    rates,
    prices: {
      list: vi.fn(async () => ({ data: tariffs })),
      create: vi.fn(async ({ product_data, recurring, expand, ...fields }) => {
        const price = {
          ...fields,
          id: 'price_demo_' + tariffs.length,
          active: true,
          livemode: false,
          billing_scheme: 'per_unit',
          recurring: { ...recurring, interval_count: 1, usage_type: 'licensed' },
          product: { ...product_data, active: true, livemode: false },
        };
        tariffs.push(price);
        return price;
      }),
    },
    taxRates: {
      list: vi.fn(async () => ({ data: rates })),
      create: vi.fn(async (fields) => {
        const rate = { ...fields, id: 'txr_demo', active: true, livemode: false };
        rates.push(rate);
        return rate;
      }),
    },
  };
}

test('demo refuses real keys even with explicit live opt-in and forwards only locally', async () => {
  const stripe = sandbox();
  const live = env.replaceAll('_test_', '_live_') + '\nALLOW_LIVE_PAYMENTS=true';
  for (const raw of [live, env.replace('pk_test_example', ''), 'BILLING_MODE=demo'])
    await expect(provision(raw, stripe, true)).rejects.toThrow();
  expect(stripe.prices.list).not.toHaveBeenCalled();
  const config = testConfig(env);
  for (const unsafe of [
    { host: '0.0.0.0' },
    { paymentEnvironment: 'live' },
    { stripeKey: 'sk_live_example' },
    { port: 0 },
  ])
    expect(() => attachListener({ ...config, ...unsafe })).toThrow(/local/);
});

test.each(['', '\r\nSTRIPE_ORGANIZATION_PLANS=[]\r\n# end\r\n'])(
  'read-only by default and idempotent on a second setup with %j',
  async (end) => {
    const stripe = sandbox(),
      raw = env + end;
    expect(await provision(raw, stripe)).toEqual({ count: 0, configured: false, raw });
    expect(stripe.rates).toHaveLength(0);
    expect(stripe.tariffs).toHaveLength(0);
    const ready = await provision(raw, stripe, true);
    expect(ready.raw.startsWith(env + '\r\nSTRIPE_ORGANIZATION_PLANS=[')).toBe(true);
    if (end) expect(ready.raw.endsWith('# end\r\n')).toBe(true);
    expect(testConfig(ready.raw).organizationPlans).toMatchObject([
      { units: 20, seats: 5, modules: ['vat'], taxRate: 'txr_demo' },
      { units: 40, seats: 10, modules: ['royalties'], taxRate: 'txr_demo' },
      { units: 120, seats: 25, modules: ['vat', 'royalties'], taxRate: 'txr_demo' },
    ]);
    expect(await provision(ready.raw, stripe, true)).toEqual(ready);
    expect(await provision(raw, stripe, true)).toEqual(ready);
    expect(stripe.tariffs.map((t) => t.unit_amount)).toEqual([240000, 480000, 720000]);
    expect(stripe.rates).toMatchObject([{ percentage: 20, inclusive: false }]);
  },
);

test('rejects custom offers, duplicate settings and mismatched remote prices', async () => {
  const stripe = sandbox();
  const { raw } = await provision(env, stripe, true);
  await expect(
    provision(raw.replace('price_demo_0', 'price_private'), stripe, true),
  ).rejects.toThrow(/personnalisées/);
  await expect(provision(raw + '\nSTRIPE_ORGANIZATION_PLANS=[]', stripe, true)).rejects.toThrow(
    /Plusieurs/,
  );
  stripe.tariffs[1].unit_amount++;
  await expect(provision(env, stripe, true)).rejects.toThrow(/conditions/);
  expect(stripe.prices.create).toHaveBeenCalledTimes(3);
  expect(stripe.taxRates.create).toHaveBeenCalledTimes(1);
});
