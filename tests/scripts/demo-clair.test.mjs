import { test, expect } from 'vitest';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { launchDemo, dates } from '../../scripts/demo-clair.mjs';
import { parseVatBatch, verifyVatManifest } from '../../shared/vat.mjs';
import { verifyRoyaltyLot, royaltyDraftFromLot } from '../../shared/royalties.mjs';
import { prepareRoyaltyDraft } from '../../zk/noir/royalties-runtime.mjs';

test('local walkthrough isolates the free partner, funds four checks and signs only the requested fixtures', async () => {
  const prefix = resolve(tmpdir()) + sep + 'clair-guided-test-';
  const dir = await mkdtemp(prefix);
  let demo;
  try {
    demo = await launchDemo({ port: 0, dir });
    const { url, origin, password, owner, guest, companyId, source } = demo;
    expect(companyId).toBe('FR00000000000');
    expect(source.jwk.d).toBeUndefined();
    const documents = await readdir(demo.dir);
    expect(documents.filter((f) => f.endsWith('.xml'))).toHaveLength(2);
    expect(documents.filter((f) => f.endsWith('.clair'))).toHaveLength(3);
    const load = async (file) =>
      JSON.parse(await readFile(join(demo.dir, file + '.clair'), 'utf8'));
    const batch = parseVatBatch(await load('tva-signee'));
    expect(batch.manifest).toMatchObject({ ...dates, companyId, count: 2 });
    expect(await verifyVatManifest(batch.manifest, [source])).toMatchObject({ valid: true });
    const declared = await load('redevances');
    expect(await verifyRoyaltyLot(declared)).toMatchObject({ valid: true, certified: false });
    const signed = await load('redevances-signees');
    expect(
      await verifyRoyaltyLot(signed, [source], Date.now(), async (lot) => {
        const check = await prepareRoyaltyDraft(royaltyDraftFromLot(lot), lot.blinding);
        return check.commitment === lot.manifest.commitment;
      }),
    ).toMatchObject({ valid: true, certified: true });
    async function client(email) {
      const login = await fetch(url + '/api/auth/login', {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      expect(login.ok).toBe(true);
      const Cookie = login.headers.get('set-cookie').split(';')[0];
      return (path) => fetch(url + '/api/' + path, { headers: { Cookie } });
    }
    const a = await client(owner),
      b = await client(guest);
    const path = 'organizations/' + demo.org;
    const workspace = await (await a(path)).json();
    expect(workspace).toMatchObject({
      role: 'admin',
      periods: [{ current: true, available: 4, seats: 3 }],
      sources: [{ id: source.id }],
    });
    expect(workspace.periods[0].modules.sort()).toEqual(['royalties', 'vat']);
    expect((await (await a(path + '/billing')).json()).enabled).toBe(false);
    expect(await (await b('organizations')).json()).toEqual([]);
    expect((await b(path)).ok).toBe(false);
  } finally {
    await demo?.close();
    if (!resolve(dir).startsWith(prefix)) expect.fail('Dossier temporaire inattendu');
    await rm(dir, { recursive: true, force: true });
  }
}, 60000);
