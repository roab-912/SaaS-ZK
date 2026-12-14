import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { generateKeyPairSync, randomUUID, createHash } from 'node:crypto';
import { tmpdir, arch, release, platform } from 'node:os';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Noir } from '@noir-lang/noir_js';
import { createNoirNode } from '../zk/noir/node.mjs';
import { executeZkOperation } from '../zk/operations.mjs';
import { createEngineRegistry } from '../zk/registry.mjs';
import { prepareRoyaltyDraft } from '../zk/noir/royalties-runtime.mjs';
import { prepareVatDraft } from '../zk/noir/vat-runtime.mjs';
import { createRoyaltyDraft, signRoyaltyLot } from '../shared/royalties.mjs';
import { royaltyCircuitValues } from '../shared/royalties-circuit.mjs';
import { signVatUblBatch, vatPublicValues } from '../shared/vat.mjs';
import { canonical } from '../shared/canonical.mjs';
import { controlVerdict, expectedContextFile } from '../shared/verification-report.mjs';
import { getControl } from '../shared/control-catalog.mjs';
import { validateTrustSnapshot } from '../shared/trust-snapshot.mjs';
import { importUblFiles } from '../src/features/vat/ubl-import.js';
import { Parser, realUblValidator, ublFiles } from '../tests/helpers/ubl.mjs';
import { royaltyTestLines } from '../tests/helpers/royalties.mjs';
import { expectedRoyalty } from '../tests/helpers/royalty-oracle.mjs';
import { restoreSnapshot } from './database-copy.mjs';

const rounds = Number(process.argv[2] ?? 1);
assert(
  Number.isInteger(rounds) && rounds >= 1 && rounds <= 10,
  'Choisissez de 1 à 10 séries de quatre contrôles.',
);
const local = await mkdtemp(join(tmpdir(), 'clair-release-'));
const live = join(local, 'original.sqlite'),
  snapshot = join(local, 'snapshot');
const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const jwk = keys.publicKey.export({ format: 'jwk' }),
  privateKey = keys.privateKey.export({ format: 'jwk' });
const issuer = { id: 'source-recette', name: 'Clôture fictive 2.0', jwk, approved: true };
const credentials = randomUUID();
const engine = createEngineRegistry(
  [createNoirNode({ Noir, crsPath: process.env.CLAIR_TEST_CRS_PATH })],
  ['prove', 'verify'],
);
const periods = { periodStart: '2026-09-01', periodEnd: '2026-09-30' };
const terms = {
  currency: 'EUR',
  contractId: 'LICENCE-A',
  contractVersion: '1',
  productReference: 'SKU-A',
  rateBps: 300,
};
const expected = expectedRoyalty(royaltyTestLines, terms.productReference, terms.rateBps);
assert.equal(expected, 30000);
const markers = new Set([
  privateKey.d,
  'inv-1',
  'cn-1',
  'SKU-B',
  'FR11111111111',
  'Client de démonstration',
  'DEMO-COMMANDE',
  '<cbc:',
  '<cac:',
]);
const secrets = new Set([credentials]);
const privateFields = new Set([
  'lineId',
  'documentId',
  'netCents',
  'creditReference',
  'lines',
  'invoices',
  'documents',
  'blinding',
  'witness',
  'privateKey',
  'vatBatch',
  'royaltyBatch',
  'privateInputs',
  'originals',
  'xml',
]);
const evidence = {},
  logs = [],
  spent = [],
  delivered = [],
  samples = [],
  durations = [];
let service,
  base,
  messages = 0,
  bytes = 0;
const clock = () => performance.now();
const round = (x) => Math.round(x * 100) / 100;
function checkPrivate(raw, allowAccess = false) {
  for (const marker of markers) assert(!raw.includes(marker), 'Donnée privée détectée.');
  if (!allowAccess) for (const secret of secrets) assert(!raw.includes(secret), 'Secret détecté.');
  JSON.parse(raw, (key, value) => {
    assert(!privateFields.has(key), 'Champ privé détecté dans le trafic ou les journaux.');
    return value;
  });
}
function rpc(command) {
  return new Promise((ok, fail) => {
    const child = service;
    const finish = () => {
      child.off('message', onMessage);
      child.off('exit', onExit);
    };
    const onMessage = (data) => {
      if (!Object.hasOwn(data, 'reply')) return;
      finish();
      ok(data.reply);
    };
    const onExit = () => {
      finish();
      fail(Error('Arrêt imprévu du serveur de recette.'));
    };
    child.on('message', onMessage);
    child.once('exit', onExit);
    child.send(command);
  });
}
async function start(path) {
  service = fork(new URL('../tests/helpers/release-server.mjs', import.meta.url), [], {
    windowsHide: true,
    execArgv: [],
  });
  service.on('message', (m) => {
    if (m.log) logs.push(m.log);
  });
  base = await rpc({ path, issuer, password: credentials });
}
async function stop(crash = false) {
  if (!service || service.exitCode !== null || service.signalCode !== null) return;
  const exit = once(service, 'exit');
  if (crash) service.kill('SIGKILL');
  else service.send({ close: true });
  await exit;
  service = null;
}
async function api(actor, path, payload, status = 200) {
  checkPrivate(JSON.stringify(path));
  const body = payload === undefined ? undefined : JSON.stringify(payload);
  const auth = path.startsWith('/auth/');
  if (body) checkPrivate(body, auth || path.startsWith('/invitations/'));
  const r = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Origin: 'http://localhost:3000',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(actor?.cookie ? { Cookie: actor.cookie } : {}),
    },
    body,
  });
  const raw = await r.text();
  messages++;
  bytes += Buffer.byteLength(raw) + Buffer.byteLength(body ?? '');
  checkPrivate(raw, path.endsWith('/send'));
  const result = JSON.parse(raw);
  assert.equal(r.status, status, path + ' ' + (result.error ?? ''));
  if (auth) actor.cookie = r.headers.get('set-cookie').split(';')[0];
  return result;
}
async function account(name, operator = false) {
  const actor = { email: name + '@example.test' };
  await api(
    actor,
    operator ? '/auth/login' : '/auth/register',
    { email: actor.email, password: credentials },
    operator ? 200 : 201,
  );
  return actor;
}

const dueDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
async function onboard(operator, name) {
  const owner = await account(name);
  const { id } = await api(owner, '/organizations', { name }, 201);
  const root = '/organizations/' + id;
  const { id: period } = await api(operator, root + '/quotes', {
    quote: 'Recette ' + name,
    starts: periods.periodStart,
    ends: dueDate,
    units: 2 * rounds,
    seats: 1,
    modules: ['royalties', 'vat'],
  });
  await api(owner, root + '/periods/' + period + '/activate', {});
  await api(owner, root + '/sources', { issuer: issuer.id, enabled: true });
  return { owner, root, id, period };
}
async function data() {
  const imported = await importUblFiles(ublFiles(2), {
    ...periods,
    Parser,
    validator: realUblValidator(),
  });
  const { companyId } = imported.draft;
  const vatBatch = await signVatUblBatch({
    ...imported,
    source: issuer,
    privateKey,
    commitment: await prepareVatDraft(imported.draft),
  });
  const draft = createRoyaltyDraft({ ...periods, companyId, lines: royaltyTestLines });
  const royaltyBatch = await signRoyaltyLot({
    draft,
    source: issuer,
    privateKey,
    commitment: await prepareRoyaltyDraft(draft),
    now: Date.now(),
    confirmedComplete: true,
    confirmedEmpty: false,
  });
  markers.add(vatBatch.blinding);
  markers.add(royaltyBatch.blinding);
  return { companyId, vatBatch, royaltyBatch };
}
async function request(customer, guest, module, inputs) {
  const { owner, root } = customer;
  const { id } = await api(
    owner,
    root + '/drafts',
    {
      module,
      ...periods,
      partner: inputs.companyId,
      contact: guest.email,
      dueDate,
      parameters: module === 'vat' ? { currency: 'EUR' } : terms,
      issuer: issuer.id,
      sourceMode: 'signed',
      requiredDocuments: ['Clôture signée'],
    },
    201,
  );
  const path = root + '/requests/' + id;
  const sent = await api(owner, path + '/send', {}, 201);
  const { invitation, contextHash, revision } = sent;
  secrets.add(invitation.secret);
  await api(guest, '/invitations/' + invitation.id + '/accept', {
    secret: invitation.secret,
    company: inputs.companyId,
  });
  const row = (await api(guest, '/received-requests')).find((r) => r.id === id);
  assert.equal(row.context_hash, contextHash);
  const funding = { requestId: id, revision };
  const circuit = await getControl(module, row.version).requestCircuit({
    requestContext: row.request_context,
    requestContextHash: contextHash,
    capacity: 10,
    ...(module === 'vat'
      ? {}
      : {
          ...funding,
          ...periods,
          contractId: terms.contractId,
          contractVersion: terms.contractVersion,
          productReference: terms.productReference,
          rateBps: terms.rateBps,
          sourceMode: 'signed',
          issuerId: issuer.id,
          issuerKeyHash: row.request_context.source.keyHash,
        }),
  });
  await api(guest, '/circuits', { funding, circuit });
  await api(guest, '/prover/authorize', { funding });
  return { module, customer, guest, path, circuit, contextHash, funding };
}
async function prepareProof(job, inputs) {
  const { circuit, compiled, funding, guest } = job;
  const { royaltyBatch, vatBatch } = inputs;
  job.envelope = await executeZkOperation(
    {
      mode: 'prove',
      circuit,
      compiled,
      issuers: [issuer],
      ...(job.module === 'vat'
        ? { vatBatch, values: vatPublicValues(vatBatch) }
        : { royaltyBatch, values: royaltyCircuitValues(royaltyBatch, circuit.royalties) }),
    },
    engine,
  );
  await api(guest, '/prover/finish', { funding });
}
async function deliver(job, measure = true) {
  const t = clock();
  const receipt = await api(job.guest, '/proofs', { funding: job.funding, envelope: job.envelope });
  if (measure) delivered.push(clock() - t);
  assert.equal(receipt.units, 0);
  assert.equal(receipt.sourceApproved, true);
  return receipt;
}
async function verify(job, measure = true) {
  const t = clock();
  const report = await api(job.customer.owner, job.path + '/verify', {
    revision: job.funding.revision,
    confirmUnits: 1,
  });
  if (measure) spent.push(clock() - t);
  assert.equal(report.units, 1);
  assert.equal(report.periodId, job.customer.period);
  assert.equal(report.proofHash, job.delivery.proofHash);
  return report;
}
async function publicCheck(job, sources) {
  const file = await api(job.customer.owner, job.path + '/proof', {
    revision: job.funding.revision,
  });
  assert.equal(createHash('sha256').update(canonical(file)).digest('hex'), job.report.proofHash);
  const compiled = await api(null, '/compile', file.circuit);
  const proof = await executeZkOperation(
    { mode: 'verify', envelope: file, compiled, issuers: sources.issuers },
    engine,
  );
  const reference = expectedContextFile(job.contextHash);
  const verdict = await controlVerdict(file, proof, sources, reference);
  assert(
    verdict.valid &&
      verdict.proofValid &&
      verdict.trust === 'approved' &&
      verdict.context === 'match',
  );
  assert.equal(verdict.cents, job.report.amountCents);
  if (job.module === 'royalties') assert.equal(verdict.cents, expected);
  if (!evidence[job.module]) {
    evidence[job.module] = { file, reference, delivery: job.delivery, report: job.report, verdict };
  }
}
function summary(values) {
  const sorted = [...values].sort((a, b) => a - b);
  assert(sorted.length > 0);
  const at = (q) => round(sorted[Math.ceil(sorted.length * q) - 1]);
  return { n: sorted.length, p50: at(0.5), p95: at(0.95), max: at(1) };
}
async function balances(customers, consumed) {
  for (const customer of customers) {
    const workspace = await api(customer.owner, customer.root);
    const period = workspace.periods.find((p) => p.id === customer.period);
    assert.equal(period.consumed, consumed);
    assert.equal(period.available, 2 * rounds - consumed);
    assert.equal(period.reserved, 0);
    assert.equal(workspace.requests.filter((r) => r.report).length, consumed);
  }
}
try {
  const inputs = await data();
  await start(live);
  const operator = await account('operator', true);
  const guest = await account('guest');
  const before = await api(guest, '/session');
  assert.equal(before.user.active, false);
  const customers = [await onboard(operator, 'atelier-a'), await onboard(operator, 'atelier-b')];
  await api(customers[0].owner, customers[1].root, undefined, 404);
  const sources = await validateTrustSnapshot(await api(null, '/verification-registry'));
  let restartMs,
    postDebitRestartMs,
    initialBytes = (await rpc({ stats: true })).dbBytes;
  const jobs = [];
  for (let n = 0; n < rounds; n++) {
    const began = clock();
    for (let i = 0; i < 2; i++) {
      const pair = await Promise.all(
        customers.map((customer, k) =>
          request(customer, guest, (k + i) % 2 ? 'vat' : 'royalties', inputs),
        ),
      );
      await Promise.all(
        pair.map(async (job) => {
          job.compiled = await api(guest, '/compile', job.circuit);
        }),
      );
      // Client work is deliberately outside the server process.
      for (const job of pair) await prepareProof(job, inputs);
      await Promise.all(
        pair.map(async (job) => {
          job.delivery = await deliver(job);
        }),
      );
      if (!n && !i) {
        samples.push(await rpc({ stats: true }));
        await stop(true);
        const t = clock();
        await start(live);
        for (const job of pair) assert.deepEqual(await deliver(job, false), job.delivery);
        restartMs = round(clock() - t);
      }
      await Promise.all(
        pair.map(async (job) => {
          job.report = await verify(job);
        }),
      );
      if (!n && i === 1) {
        samples.push(await rpc({ stats: true }));
        await stop(true);
        const t = clock();
        await start(live);
        for (const job of pair) assert.deepEqual(await verify(job, false), job.report);
        postDebitRestartMs = round(clock() - t);
      }
      for (const job of pair) {
        assert.deepEqual(await verify(job, false), job.report);
        await publicCheck(job, sources);
        jobs.push(job);
      }
    }
    await balances(customers, 2 * (n + 1));
    durations.push(round(clock() - began));
    console.log('Série validée', n + 1, '/', rounds);
    // Keep the normal per-IP and compilation limits enabled.
    if (n + 1 < rounds) await delay(61000);
  }
  assert.deepEqual((await api(guest, '/session')).usage, before.usage);
  assert.deepEqual(await api(guest, '/proofs'), []);
  assert.deepEqual(await api(guest, '/circuits'), []);
  const last = await rpc({ stats: true });
  samples.push(last);
  const backed = clock();
  const saved = await rpc({ backup: snapshot });
  const backupMs = round(clock() - backed);
  await stop();
  const restoreAt = clock();
  const restored = await restoreSnapshot(snapshot, join(local, 'restored'));
  assert.equal(restored.sha256, saved.sha256);
  await start(restored.path);
  await balances(customers, 2 * rounds);
  const restoreMs = round(clock() - restoreAt);
  const received = await api(guest, '/received-requests');
  const workspaces = await Promise.all(customers.map((c) => api(c.owner, c.root)));
  for (const job of jobs) {
    const byId = (r) => r.id === job.funding.requestId;
    assert.deepEqual(received.find(byId).delivery, job.delivery);
    const workspace = workspaces[customers.indexOf(job.customer)];
    assert.deepEqual(workspace.requests.find(byId).report, job.report);
    const proof = await api(job.customer.owner, job.path + '/proof', { revision: 1 });
    assert.deepEqual(proof, job.envelope);
  }
  for (const job of jobs.slice(0, 2)) assert.deepEqual(await verify(job, false), job.report);
  await balances(customers, rounds * 2);
  await stop();
  for (const log of logs) checkPrivate(log);
  assert(logs.length > 0);
  const results = {
    version: '2.0.0',
    time: new Date().toISOString(),
    node: process.versions.node,
    platform: platform() + ' ' + release() + ' ' + arch(),
    organizations: 2,
    freeRespondents: 1,
    requests: jobs.length,
    rounds,
    roundMs: durations,
    referenceRoyaltyCents: expected,
    deliveryMs: summary(delivered),
    verificationMs: summary(spent),
    coldCompileWaitMs: summary(samples.flatMap((s) => s.waitMs)),
    beginImmediateMs: summary(samples.flatMap((s) => s.writeMs)),
    busy: samples.reduce((sum, s) => sum + s.busy, 0),
    serverPeakRssMiB: round(Math.max(...samples.map((s) => s.peakRss)) / 1048576),
    serverCpuMsPerRequest: round(samples.reduce((sum, s) => sum + s.cpuMs, 0) / jobs.length),
    sqliteBytesPerRequest: round((last.dbBytes - initialBytes) / jobs.length),
    recovery: {
      restartMs,
      postDebitRestartMs,
      backupMs,
      restoreMs,
      schema: restored.schema,
      recoveredProofs: jobs.length,
      recoveredReceipts: 2 * jobs.length,
      consumedPerOrganization: 2 * rounds,
      guestUnits: 0,
    },
    privacy: {
      httpExchanges: messages,
      jsonBytes: bytes,
      logRecords: logs.length,
      privateFieldNames: privateFields.size,
      privateMarkers: markers.size,
      matches: 0,
      paymentMode: 'demo',
    },
  };
  const out = resolve('data', 'release-2.0');
  await mkdir(out, { recursive: true });
  const dir = await mkdtemp(join(out, 'run-'));
  async function save(name, value) {
    const raw = JSON.stringify(value, null, 2) + '\n';
    checkPrivate(raw);
    await writeFile(join(dir, name), raw, { flag: 'wx' });
  }
  await save('sources.clair', sources);
  for (const [name, { file, reference, ...checks }] of Object.entries(evidence)) {
    await save(name + '.preuve.clair', file);
    await save(name + '.demande.clair', reference);
    await save(name + '.recus.json', checks);
  }
  await save('mesures.json', results);
  console.log(dir, JSON.stringify(results));
} finally {
  await stop(true);
  await rm(local, { recursive: true, force: true });
}
