import Stripe from 'stripe';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from '../server/config.mjs';

export const examples = [
  { id: 'vat', name: 'TVA', euros: 2400, seats: 5, units: 20, modules: ['vat'] },
  {
    id: 'royalties',
    name: 'Redevances',
    euros: 4800,
    seats: 10,
    units: 40,
    modules: ['royalties'],
  },
  {
    id: 'combined',
    name: 'TVA et redevances',
    euros: 7200,
    seats: 25,
    units: 120,
    modules: ['vat', 'royalties'],
  },
];
const namespace = 'clair_demo_20_v1';
const key = (offer) => namespace + '_' + offer.id;
function ensure(condition, message) {
  if (!condition) throw Error(message);
}
export function testConfig(raw) {
  const env = parseEnv(raw);
  const c = loadConfig({}, env);
  ensure(
    c.mode === 'stripe' &&
      c.paymentEnvironment === 'test' &&
      /^(sk|rk)_test_/.test(c.stripeKey) &&
      c.stripePublishableKey.startsWith('pk_test_'),
    'Utilisez les clés Stripe de test et BILLING_MODE=stripe dans .env.',
  );
  return c;
}

export async function provision(raw, stripe, apply = false) {
  const config = testConfig(raw);
  const setting = 'STRIPE_ORGANIZATION_PLANS';
  const lines = [...raw.matchAll(/^[ \t]*(?:export[ \t]+)?STRIPE_ORGANIZATION_PLANS[ \t]*=.*$/gm)];
  ensure(lines.length <= 1, 'Plusieurs configurations annuelles dans .env.');
  const current = config.organizationPlans;
  if (!current.length && lines.length)
    ensure(
      !lines[0][0].includes('#') &&
        /^\s*(?:\[\s*\]|'\[\s*\]'|"\[\s*\]"|''|"")?\s*$/.test(lines[0][0].split('=').at(-1)),
      'Conservez une seule ligne JSON sans commentaire pour les offres.',
    );
  const prices = await stripe.prices.list({
    lookup_keys: examples.map(key),
    limit: 10,
    expand: ['data.product'],
  });
  const found = new Map(prices.data.map((p) => [p.lookup_key, p]));
  const rates = await stripe.taxRates.list({ active: true, limit: 100 });
  let tax = rates.data.find((r) => r.metadata?.demo === namespace);
  const checkTax = (r) =>
    ensure(
      r.active &&
        r.livemode === false &&
        !r.inclusive &&
        r.percentage === 20 &&
        r.metadata?.demo === namespace,
      'Taux de test incompatible.',
    );
  if (tax) checkTax(tax);
  const checkPrice = (p, offer) =>
    ensure(
      p.livemode === false &&
        p.active &&
        p.currency === 'eur' &&
        p.lookup_key === key(offer) &&
        p.unit_amount === offer.euros * 100 &&
        p.billing_scheme === 'per_unit' &&
        p.tax_behavior === 'exclusive' &&
        p.recurring?.interval === 'year' &&
        p.recurring.interval_count === 1 &&
        p.recurring.usage_type === 'licensed' &&
        p.metadata?.demo === namespace &&
        p.product?.active === true &&
        p.product.livemode === false &&
        p.product.metadata?.demo === namespace,
      'Un tarif existe déjà avec des conditions différentes.',
    );
  for (const offer of examples) {
    const p = found.get(key(offer));
    if (p) checkPrice(p, offer);
  }
  const getPlan = ({ name, seats, units, modules, ...offer }) => ({
    name,
    price: found.get(key(offer))?.id,
    taxRate: tax?.id,
    seats,
    units,
    modules,
  });
  if (current.length) {
    ensure(
      tax &&
        found.size === examples.length &&
        JSON.stringify(current) === JSON.stringify(examples.map(getPlan)),
      'Des offres personnalisées existent déjà. Configuration laissée intacte.',
    );
  }
  if (!apply) return { count: found.size, configured: !!current.length, raw };
  if (!tax) {
    tax = await stripe.taxRates.create(
      {
        display_name: 'TVA démo',
        percentage: 20,
        inclusive: false,
        country: 'FR',
        description: 'Simulation Clair uniquement',
        metadata: { demo: namespace },
      },
      { idempotencyKey: namespace + '_tax' },
    );
    checkTax(tax);
  }
  for (const offer of examples) {
    if (found.has(key(offer))) continue;
    const metadata = { demo: namespace };
    const p = await stripe.prices.create(
      {
        lookup_key: key(offer),
        currency: 'eur',
        unit_amount: offer.euros * 100,
        product_data: { name: 'Clair Démo · ' + offer.name, metadata },
        metadata,
        recurring: { interval: 'year' },
        tax_behavior: 'exclusive',
        expand: ['product'],
      },
      { idempotencyKey: key(offer) },
    );
    checkPrice(p, offer);
    found.set(key(offer), p);
  }
  const plans = examples.map(getPlan);
  const newline = raw.includes('\r\n') ? '\r\n' : '\n';
  const settingLine = setting + '=' + JSON.stringify(plans);
  const next = current.length
    ? raw
    : lines.length
      ? raw.slice(0, lines[0].index) + settingLine + raw.slice(lines[0].index + lines[0][0].length)
      : raw + (raw.endsWith('\n') ? '' : newline) + settingLine + newline;
  ensure(
    JSON.stringify(testConfig(next).organizationPlans) === JSON.stringify(plans),
    'Relisez la configuration locale.',
  );
  return { count: found.size, configured: true, raw: next };
}

async function main() {
  const raw = await readFile('.env', 'utf8');
  const c = testConfig(raw);
  const apply = process.argv.length === 3 && process.argv[2] === '--apply';
  const result = await provision(
    raw,
    new Stripe(c.stripeKey, { timeout: 15000, maxNetworkRetries: 2 }),
    apply,
  );
  if (raw !== result.raw) {
    ensure(
      (await readFile('.env', 'utf8')) === raw,
      'Le fichier .env a changé. Relancez la commande.',
    );
    if (result.raw.startsWith(raw)) await appendFile('.env', result.raw.slice(raw.length));
    else await writeFile('.env', result.raw, { mode: 0o600 });
  }
  console.log(
    'Tarifs annuels de démonstration dans Stripe test',
    result.count,
    'sur',
    examples.length,
  );
  console.log(
    result.configured
      ? 'Configuration locale prête.'
      : 'Relancez avec --apply pour créer les tarifs et les relier à .env.',
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch((error) => {
    console.error(
      error.type ? 'Erreur Stripe en mode test. Vérifiez la clé et ses droits.' : error.message,
      error.code ?? '',
    );
    process.exitCode = 1;
  });
