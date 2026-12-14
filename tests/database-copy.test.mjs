import { test, expect } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Noir } from '@noir-lang/noir_js';
import { openDatabase as openV1 } from './fixtures/database-1.0.mjs';
import { openDatabase } from '../server/database.mjs';
import { createRepository } from '../server/repository.mjs';
import { saveSnapshot, restoreSnapshot } from '../scripts/database-copy.mjs';
import { template } from '../shared/circuit.mjs';
import { createCompiler } from '../server/compiler.mjs';
import { createNoirNode } from '../zk/noir/node.mjs';
import { executeZkOperation } from '../zk/operations.mjs';
import { createEngineRegistry } from '../zk/registry.mjs';
import { ublFixture } from './helpers/ubl.mjs';

test(
  'a live 1.0 backup migrates in isolation and keeps real proof archives, the paid plan, trial history and personal quotas',
  { timeout: 240000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clair-v1-'));
    const source = join(dir, 'v1.sqlite'),
      snapshot = join(dir, 'copy'),
      target = join(dir, 'restore');
    let db = openV1(source);
    try {
      const now = Date.now(),
        period = new Date(now).toISOString().slice(0, 7);
      db.prepare(
        `INSERT INTO users (id,email,password,created,customer,status,expires,subscription,plan,trial_expires,trial_used)
      VALUES ('u','demo@example.test','fixture','2026-01-01','cus_demo','active',?,'sub_demo','essential',?,1)`,
      ).run(now + 86400000, now - 10000);
      const old = createRepository(db);
      const compiler = createCompiler();
      const registry = createEngineRegistry(
        [createNoirNode({ Noir, crsPath: process.env.CLAIR_TEST_CRS_PATH })],
        ['prove', 'verify'],
      );
      const v = await ublFixture(2, true);
      old.saveIssuer(v.issuers[0]);
      const generic = {
        circuit: template(),
        values: { birth: '1990-02-28', cutoff: '2008-09-21' },
      };
      async function prove(payload) {
        const compiled = await compiler.compile(payload.circuit);
        return executeZkOperation({ mode: 'prove', compiled, ...payload }, registry);
      }
      for (const payload of [
        generic,
        { circuit: v.circuit, values: v.values, vatBatch: v.batch, issuers: v.issuers },
      ]) {
        const proof = await prove(payload);
        old.saveCircuit('u', proof.circuitHash, proof.circuit);
        old.saveProof('u', proof);
      }
      const token = old.reserveProof('u', period, now, 3).token;
      old.finishProof('u', token, true, now);
      const user = old.userById('u'),
        usage = old.usage('u', period, now),
        archives = old.listProofs('u');
      expect(usage).toEqual({ circuits: 2, proofs: 2, generations: 1, pending: 0 });
      expect(archives.map((a) => a.envelope.format).sort()).toEqual([
        'clair-proof/1',
        'clair-proof/vat-1',
      ]);
      expect((await saveSnapshot(source, snapshot)).schema).toBe(3);
      await expect(saveSnapshot(source, snapshot)).rejects.toMatchObject({ code: 'EEXIST' });
      const restored = await restoreSnapshot(snapshot, target);
      expect(db.prepare('PRAGMA user_version').get().user_version).toBe(3);
      db.close();
      db = openDatabase(restored.path);
      const current = createRepository(db);
      expect(db.prepare('PRAGMA user_version').get().user_version).toBe(7);
      expect(current.userById('u')).toEqual(user);
      expect(current.usage('u', period, now)).toEqual(usage);
      expect(current.listProofs('u')).toEqual(archives);
      expect(current.listCircuits('u')).toHaveLength(2);
      for (const { envelope } of current.listProofs('u')) {
        const compiled = await compiler.compile(envelope.circuit);
        expect(
          (
            await executeZkOperation(
              { mode: 'verify', envelope, compiled, issuers: current.listIssuers() },
              registry,
            )
          ).valid,
        ).toBe(true);
      }
      const fresh = current.reserveProof('u', period, now, 2);
      current.saveProof('u', await prove(generic));
      current.finishProof('u', fresh.token, true, now);
      expect(() => current.reserveProof('u', period, now, 2)).toThrow(/Quota/);
      await expect(restoreSnapshot(snapshot, target)).rejects.toMatchObject({ code: 'EEXIST' });
      await appendFile(join(snapshot, 'clair.sqlite'), 'corrupted');
      await expect(restoreSnapshot(snapshot, join(dir, 'bad'))).rejects.toThrow(/Empreinte/);
    } finally {
      if (db.isOpen) db.close();
      await rm(dir, { recursive: true, force: true });
    }
  },
);
test('newer schema versions are never downgraded by startup', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'clair-future-'));
  try {
    const path = join(dir, 'unknown.sqlite');
    const future = new DatabaseSync(path);
    future.exec('PRAGMA user_version=99');
    future.close();
    expect(() => openDatabase(path)).toThrow(/plus récente/);
    const after = new DatabaseSync(path, { readOnly: true });
    try {
      expect(after.prepare('PRAGMA user_version').get().user_version).toBe(99);
      expect(after.prepare('SELECT * FROM sqlite_master').all()).toEqual([]);
    } finally {
      after.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
