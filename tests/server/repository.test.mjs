import { test, expect } from 'vitest';
import { openDatabase } from '../../server/database.mjs';
import { createRepository } from '../../server/repository.mjs';
import { Worker } from 'node:worker_threads';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const now = Date.UTC(2026, 0, 10);
const terms = {
  quote: 'Q1',
  starts: '2026-01-01',
  ends: '2026-03-31',
  units: 3,
  seats: 1,
  modules: ['royalties', 'vat'],
};
function pilot(repo, owner, name, conditions = terms) {
  const org = repo.createOrganization(name, owner).id;
  const period = repo.grantPilot(org, conditions, owner, now);
  repo.activatePilot(org, period, owner, now);
  return org;
}

test('partner places, original funding period, retry and rollback are isolated from personal usage', () => {
  const db = openDatabase(':memory:'),
    repo = createRepository(db);
  try {
    const owner = repo.createUser('owner@test.fr', 'hash').id;
    const a = pilot(repo, owner, 'A'),
      b = pilot(repo, owner, 'B');
    const draft = (org, partner, contact) =>
      repo.createControlDraft(
        org,
        owner,
        { module: 'royalties', partner, contact, dueDate: '2026-04-30' },
        now,
      ).id;
    const one = draft(a, 'partner', 'one@test.fr'),
      two = draft(a, 'partner', 'two@test.fr'),
      three = draft(a, 'other', 'one@test.fr');
    const other = draft(b, 'partner', 'one@test.fr');
    const balance = (org) => repo.organizationWorkspace(org, owner, now).periods[0];
    expect(() => repo.transitionControl(b, one, 'sent', now)).toThrow('introuvable');
    for (const request of [one, two, one]) repo.transitionControl(a, request, 'sent', now);
    repo.transitionControl(b, other, 'sent', now);
    expect(balance(a)).toMatchObject({ available: 1, reserved: 2, partners: 1, consumed: 0 });
    expect(() => repo.transitionControl(a, three, 'sent', now)).toThrow('partenaires');
    repo.transitionControl(a, two, 'declined', now);
    repo.transitionControl(a, one, 'accepted', now);
    repo.transitionControl(a, one, 'delivered', now);
    expect(balance(a)).toMatchObject({ reserved: 1, consumed: 0 });
    const april = Date.UTC(2026, 3, 1);
    expect(() => repo.transitionControl(a, three, 'sent', april)).toThrow('indisponible');
    // Fail the last write of a verification to exercise rollback of the state change.
    db.exec(
      "CREATE TRIGGER simulated_failure BEFORE INSERT ON control_events WHEN NEW.event='verificationSucceeded' BEGIN SELECT RAISE(ABORT,'interruption'); END",
    );
    expect(() => repo.transitionControl(a, one, 'verificationSucceeded', april)).toThrow(
      'interruption',
    );
    expect(balance(a)).toMatchObject({ reserved: 1, consumed: 0 });
    db.exec('DROP TRIGGER simulated_failure');
    for (let i = 0; i < 2; i++) repo.transitionControl(a, one, 'verificationSucceeded', april);
    expect(balance(a)).toMatchObject({ reserved: 0, consumed: 1, partners: 1, available: 2 });
    repo.transitionControl(b, other, 'cancelled', now);
    expect(balance(b)).toMatchObject({ reserved: 0, consumed: 0, partners: 0, available: 3 });
    expect(repo.usage(owner, '2026-01', now)).toMatchObject({
      generations: 0,
      circuits: 0,
      proofs: 0,
    });
    repo.saveIssuer({ id: 'erp', name: 'ERP', approved: true, jwk: { x: 'first' } });
    repo.setOrganizationSource(a, 'erp', true);
    expect(repo.organizationWorkspace(b, owner).sources).toEqual([]);
    const vat = repo.createControlDraft(
      a,
      owner,
      { partner: 'partner', module: 'vat', contact: 'a@test.fr', issuer: 'erp' },
      now,
    );
    repo.saveIssuer({ id: 'erp', name: 'ERP', approved: true, jwk: { x: 'rotated' } });
    expect(() => repo.transitionControl(a, vat.id, 'sent', now)).toThrow('Source');
    expect(repo.organizationWorkspace(a, owner).sources).toEqual([]);
  } finally {
    db.close();
  }
});

test('two SQLite connections competing for the last unit produce one reservation', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'clair-contention-')),
    path = join(dir, 'test.sqlite');
  const db = openDatabase(path),
    repo = createRepository(db);
  const workers = [];
  try {
    const owner = repo.createUser('test@example.test', 'digest').id;
    const org = pilot(repo, owner, 'Test', { ...terms, units: 1 });
    const source = `
      const {workerData,parentPort}=require('node:worker_threads');
      (async()=>{
        const {DatabaseSync}=require('node:sqlite');
        const {createRepository}=await import(workerData.repoUrl);
        const db=new DatabaseSync(workerData.path);
        db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
        const gate=new Int32Array(workerData.gate);
        parentPort.postMessage('ready');
        Atomics.wait(gate,0,0);
        try { parentPort.postMessage(createRepository(db).transitionControl(workerData.org,workerData.request,'sent',workerData.now)); }
        catch(error){ parentPort.postMessage(error.message); }
        finally{db.close()}
      })();
    `;
    const gate = new SharedArrayBuffer(4);
    const repoUrl = new URL('../../server/repository.mjs', import.meta.url).href;
    const ready = [],
      results = [];
    for (let i = 0; i < 2; i++) {
      const request = repo.createControlDraft(
        org,
        owner,
        { partner: 'p', contact: 'test@example.test', module: 'royalties' },
        now,
      ).id;
      const worker = new Worker(source, {
        eval: true,
        execArgv: [],
        workerData: { repoUrl, path, org, request, now, gate },
      });
      workers.push(worker);
      ready.push(
        new Promise((resolve, reject) => {
          worker.once('message', resolve);
          worker.once('error', reject);
        }),
      );
      results.push(
        new Promise((resolve) =>
          worker.on('message', (m) => {
            if (m !== 'ready') resolve(m);
          }),
        ),
      );
    }
    await Promise.all(ready);
    Atomics.store(new Int32Array(gate), 0, 1);
    Atomics.notify(new Int32Array(gate), 0);
    expect(await Promise.all(results)).toEqual(
      expect.arrayContaining(['invited', 'Capacité de contrôles épuisée.']),
    );
    expect(repo.organizationWorkspace(org, owner, now).periods[0]).toMatchObject({
      reserved: 1,
      available: 0,
    });
  } finally {
    await Promise.all(workers.map((w) => w.terminate()));
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test('repository owns serialization, deduplication and user boundaries', () => {
  const db = openDatabase(':memory:'),
    repo = createRepository(db);
  try {
    const a = repo.createUser('a@example.test', 'digest'),
      b = repo.createUser('b@example.test', 'digest');
    const c = repo.saveCircuit(a.id, 'hash', { version: 1 });
    expect(repo.saveCircuit(a.id, 'hash', {}).id).toBe(c.id);
    repo.deleteCircuit(b.id, c.id);
    expect(repo.listCircuits(a.id)).toHaveLength(1);
    expect(repo.listCircuits(b.id)).toEqual([]);
    const p = repo.saveProof(a.id, { proof: 'test' });
    repo.deleteProof(b.id, p.id);
    expect(repo.listProofs(a.id)[0].envelope.proof).toBe('test');
    repo.deleteProof(a.id, p.id);
    expect(repo.listProofs(a.id)).toEqual([]);
    repo.setCustomer(a.id, 'cus');
    repo.updateSubscription('cus', 'active', 100, 'sub');
    expect(repo.userById(a.id).subscription).toBe('sub');
    repo.setCheckout(a.id, 'cs');
    expect(repo.getCheckout(a.id)).toBe('cs');
    repo.createSession('expired', a.id, 1, 0);
    repo.createSession('valid', a.id, 200, 10);
    expect(repo.userForSession('expired', 10)).toBeUndefined();
    expect(repo.userForSession('valid', 20).id).toBe(a.id);
    repo.deleteSession('valid');
    expect(repo.userForSession('valid', 20)).toBeUndefined();
    repo.saveIssuer({ id: 'issuer', name: 'Issuer', jwk: { kty: 'EC' }, approved: true });
    expect(repo.listIssuers()).toHaveLength(1);
    repo.saveIssuer({ id: 'issuer', name: 'Issuer', jwk: { kty: 'EC' }, approved: false });
    expect(repo.listIssuers()).toEqual([]);
    repo.deleteCircuit(a.id, c.id);
    expect(repo.listCircuits(a.id)).toEqual([]);
  } finally {
    db.close();
  }
});
