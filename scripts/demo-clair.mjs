import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv, promisify } from 'node:util';
import { execFile, spawn } from 'node:child_process';
import { openDatabase } from '../server/database.mjs';
import { createRepository } from '../server/repository.mjs';
import { createApp } from '../server/app.mjs';
import { startServer } from '../server/index.mjs';
import { hashPassword } from '../server/passwords.mjs';
import { testConfig } from './stripe-demo.mjs';
import {
  createDeclaredRoyaltyLot,
  createRoyaltyDraft,
  signRoyaltyLot,
} from '../shared/royalties.mjs';
import { signVatUblBatch } from '../shared/vat.mjs';
import { prepareRoyaltyDraft } from '../zk/noir/royalties-runtime.mjs';
import { prepareVatDraft } from '../zk/noir/vat-runtime.mjs';
import { importUblFiles } from '../src/features/vat/ubl-import.js';
import { Parser, realUblValidator, ublFiles } from '../tests/helpers/ubl.mjs';
import { royaltyTestLines } from '../tests/helpers/royalties.mjs';

const cli = process.platform === 'win32' ? 'stripe.exe' : 'stripe';
const events = [
  'checkout.session.completed',
  'checkout.session.expired',
  'invoice.paid',
  'invoice.payment_failed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'customer.subscription.pending_update_applied',
  'customer.subscription.pending_update_expired',
];
export const dates = { periodStart: '2026-09-01', periodEnd: '2026-09-30' };
export async function makeDemoFiles(parent) {
  const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const source = {
    id: 'source-atelier',
    name: 'Facturation Atelier',
    approved: true,
    jwk: pair.publicKey.export({ format: 'jwk' }),
  };
  const privateKey = pair.privateKey.export({ format: 'jwk' });
  const files = ublFiles(2);
  const vat = await importUblFiles(files, { ...dates, Parser, validator: realUblValidator() });
  const companyId = vat.draft.companyId;
  const draft = createRoyaltyDraft({ ...dates, companyId, lines: royaltyTestLines });
  const lot = createDeclaredRoyaltyLot(draft, { confirmed: true });
  const signed = await signRoyaltyLot({
    draft,
    source,
    privateKey,
    commitment: await prepareRoyaltyDraft(draft),
    now: Date.now(),
    confirmedComplete: true,
    confirmedEmpty: false,
  });
  const batch = await signVatUblBatch({
    ...vat,
    source,
    privateKey,
    commitment: await prepareVatDraft(vat.draft),
  });
  await mkdir(parent, { recursive: true });
  const dir = await mkdtemp(join(parent, 'session-'));
  const save = (name, value) =>
    writeFile(join(dir, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  await save('redevances.clair', lot);
  await save('redevances-signees.clair', signed);
  await save('tva-signee.clair', batch);
  for (const file of files) await writeFile(join(dir, file.name), file.bytes, { flag: 'wx' });
  return { source, dir, companyId };
}

// Only forward to the local server we have just bound. Keep CLI secrets out of logs.
function cliOptions(config) {
  return {
    windowsHide: true,
    env: { ...process.env, STRIPE_API_KEY: config.stripeKey, STRIPE_CLI_TELEMETRY_OPTOUT: '1' },
  };
}
export async function stripeSettings(raw) {
  const config = testConfig(raw);
  if (!config.organizationPlans.length)
    throw Error('Configurez les forfaits via npm run stripe:demo -- --apply.');
  let result;
  try {
    result = await promisify(execFile)(cli, ['listen', '--print-secret'], {
      ...cliOptions(config),
      timeout: 20000,
    });
  } catch {
    throw Error('Stripe CLI indisponible. Vérifiez son installation et la clé de test.');
  }
  const secret = result.stdout.match(/whsec_[A-Za-z0-9]+/)?.[0];
  if (!secret) throw Error('Signature de test Stripe CLI indisponible.');
  return { ...parseEnv(raw), STRIPE_WEBHOOK_SECRET: secret };
}
export function attachListener(config) {
  if (
    config.host !== '127.0.0.1' ||
    !Number.isInteger(config.port) ||
    config.port < 1 ||
    config.paymentEnvironment !== 'test' ||
    !/^([sr]k)_test_/.test(config.stripeKey)
  )
    throw Error('Seul un serveur de test local est autorisé.');
  const child = spawn(
    cli,
    [
      'listen',
      '--forward-to',
      'http://127.0.0.1:' + config.port + '/api/billing/webhook',
      '--events',
      events.join(','),
    ],
    { ...cliOptions(config), stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let settled = false,
    pending = '';
  const ready = new Promise((ok, fail) => {
    const stop = () => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        fail(Error('Stripe CLI ne confirme pas la signature. Vérifiez la connexion.'));
      }
    };
    const timer = setTimeout(stop, 25000);
    child.once('error', stop);
    child.once('exit', () => {
      if (!settled) stop();
      else if (!child.killed)
        console.error('Écoute Stripe interrompue. Relancez la démo avant de continuer.');
    });
    const read = (chunk) => {
      if (settled) return;
      pending = (pending + chunk.toString()).slice(-8192);
      if (pending.includes(config.stripeWebhookSecret)) {
        clearTimeout(timer);
        settled = true;
        pending = '';
        ok();
      }
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
  });
  return { ready, close: () => child.kill() };
}

export async function launchDemo({
  stripe = false,
  port = 3003,
  dir = resolve('data/demo-clair'),
  log = console,
} = {}) {
  const env = stripe
    ? await stripeSettings(await readFile('.env', 'utf8'))
    : { BILLING_MODE: 'demo' };
  const kit = await makeDemoFiles(dir);
  const db = openDatabase(':memory:');
  let server, listener;
  const close = async () => {
    listener?.close();
    if (server) await server.close();
    else if (db.isOpen) db.close();
  };
  try {
    const repo = createRepository(db);
    const password = randomBytes(14).toString('hex');
    const owner = 'gestion@example.test',
      guest = 'partenaire@example.test';
    const user = repo.createUser(owner, await hashPassword(password));
    repo.createUser(guest, await hashPassword(password));
    const org = repo.createOrganization('Atelier Clair', user.id).id;
    const now = Date.now();
    const period = repo.grantPilot(
      org,
      {
        quote: 'Pilote Découverte',
        starts: dates.periodStart,
        ends: new Date(now + 365 * 86400000).toISOString().slice(0, 10),
        units: 4,
        seats: 3,
        modules: ['royalties', 'vat'],
      },
      user.id,
      now,
    );
    repo.activatePilot(org, period, user.id, now);
    repo.saveIssuer(kit.source);
    repo.setOrganizationSource(org, kit.source.id, true);
    const url = 'http://localhost:' + port;
    server = await startServer({
      args: ['--built'],
      env: {
        ...env,
        DB_PATH: ':memory:',
        PORT: String(port),
        APP_URL: url,
        HOST: '127.0.0.1',
        ADMIN_USER_IDS: '',
        NODE_ENV: 'development',
      },
      appFactory: (options) => createApp({ ...options, database: db, logger: log }),
    });
    if (stripe) {
      listener = attachListener(server.config);
      await listener.ready;
    }
    return {
      ...kit,
      url: 'http://localhost:' + server.server.address().port,
      origin: url,
      owner,
      guest,
      password,
      org,
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

async function main() {
  const stripe = process.argv.includes('--stripe');
  const demo = await launchDemo({ stripe });
  console.log('Clair · démonstration isolée', demo.url);
  console.log(
    'Gestionnaire',
    demo.owner,
    '\nPartenaire',
    demo.guest,
    '\nMot de passe temporaire des deux comptes',
    demo.password,
  );
  console.log('Dossier fictif de cette session', demo.dir);
  console.log('Partenaire', demo.companyId, '· du 01/09/2026 au 30/09/2026 · C-1 · SKU-A · 3 %');
  console.log(
    'Suivez le guide docs/DEMO-CLAIR.md dans deux fenêtres distinctes (normale et privée).',
  );
  console.log(
    stripe
      ? 'Stripe test et notifications actifs. Les objets de test restent dans Stripe.'
      : 'Pilote local sans paiement.',
  );
  console.log('Fermez avec Ctrl+C. La base temporaire est ensuite perdue.');
  let closing = false;
  const stop = async () => {
    if (!closing) {
      closing = true;
      await demo.close();
    }
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch((error) => {
    console.error(error.code === 'EADDRINUSE' ? 'Le port 3003 est occupé.' : error.message);
    process.exitCode = 1;
  });
