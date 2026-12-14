import { royaltyFixture } from './helpers/royalties.mjs';
import { getControl, controlContextHash } from '../shared/control-catalog.mjs';
import { controlVerdict, expectedContextFile } from '../shared/verification-report.mjs';
import { validateTrustSnapshot } from '../shared/trust-snapshot.mjs';
import { test, expect } from 'vitest';
import { chromium } from '@playwright/test';
import { Noir } from '@noir-lang/noir_js';
import { UltraHonkBackend } from '@aztec/bb.js';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, realpath } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { createWriteStream } from 'node:fs';
import { join, resolve } from 'node:path';
import { once } from 'node:events';
import { serverFixture } from './helpers/server.mjs';
import { OFFLINE_EXTRACTION } from '../server/offline-bundle.mjs';
import { digestFile } from '../scripts/build-offline.mjs';
import { offlineFixture } from './helpers/offline.mjs';
import { privateFixture } from './helpers/private-attestation.mjs';
import { compileCircuit } from '../server/compiler.mjs';
import { createNoirRuntime } from '../zk/noir/runtime.mjs';
import { circomBrowsers } from '../zk/circom/browser.mjs';
import { createEngineRegistry } from '../zk/registry.mjs';
import { executeZkOperation } from '../zk/operations.mjs';
import { signAttestation } from '../shared/attestations.mjs';
import { ENGINE, PLONK_ENGINE, FFLONK_ENGINE } from '../shared/engines.mjs';
test('downloaded Windows application verifies all engines, private signatures and 500 invoices without network', async () => {
  const temp = await offlineFixture(),
    online = await serverFixture();
  let child, browser;
  try {
    const f = await privateFixture();
    const { ublFixture } = await import('./helpers/ubl.mjs');
    const v = await ublFixture(500, true);
    const small = await ublFixture(2, true, 'vat-small');
    const declared = await royaltyFixture(),
      signed = await royaltyFixture({ mode: 'signed' });
    for (const issuer of [signed.issuer, small.issuers[0]])
      online.db
        .prepare('INSERT INTO issuers(id,name,jwk,approved) VALUES(?,?,?,1)')
        .run(issuer.id, issuer.name, JSON.stringify(issuer.jwk));
    online.db
      .prepare('INSERT INTO issuers(id,name,jwk,approved) VALUES(?,?,?,1)')
      .run('source-1', 'Source de test', JSON.stringify(f.keys.publicKey));
    online.db
      .prepare('INSERT INTO issuers(id,name,jwk,approved) VALUES(?,?,?,1)')
      .run('vat-demo', 'Autorité TVA test', JSON.stringify(v.pub));
    const response = await online.request('/offline-verifier');
    expect(response.status).toBe(200);
    // GitHub Windows runners can supply an 8.3 alias for TEMP. Extract from
    // the real directory, using the same relative paths as the launcher.
    const root = await realpath(temp.dir);
    const download = join(root, 'download.zip');
    await pipeline(Readable.fromWeb(response.body), createWriteStream(download));
    const outer = join(root, 'Clair hors ligne'),
      app = join(outer, 'logiciel');
    await mkdir(outer);
    await promisify(execFile)('tar.exe', ['-x', '-f', download, '-C', outer], {
      windowsHide: true,
      timeout: 90000,
    });
    await promisify(execFile)(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', OFFLINE_EXTRACTION],
      { cwd: outer, windowsHide: true, timeout: 120000 },
    );
    const executable = join(app, 'node.exe');
    expect(await digestFile(executable)).toEqual(await digestFile(process.execPath));
    expect(JSON.parse(await readFile(join(outer, 'sources.clair'), 'utf8')).issuers).toHaveLength(
      4,
    );
    const trusted = await validateTrustSnapshot(
      await (await online.request('/verification-registry')).json(),
    );
    child = spawn(
      executable,
      [
        '--import',
        './offline/network.mjs',
        './offline/server.mjs',
        '--trust',
        '../sources.clair',
        '--no-browser',
      ],
      {
        cwd: app,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          SystemRoot: process.env.SystemRoot,
          PATH: process.env.PATH,
          TEMP: root,
          TMP: root,
        },
      },
    );
    let log = '',
      errors = '';
    child.stderr.on('data', (chunk) => {
      errors += chunk;
    });
    const address = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Portable startup timeout: ' + errors)), 30000);
      child.stdout.on('data', (chunk) => {
        log += chunk;
        const m = /http:\/\/127\.0\.0\.1:\d+/.exec(log);
        if (m) {
          clearTimeout(timer);
          resolve(m[0]);
        }
      });
      child.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        reject(Error('Portable startup failed ' + code + ': ' + errors));
      });
    });
    const html = await (await fetch(address)).text(),
      token = /name="clair-token"\s+content="([a-f0-9]{64})"/.exec(html)[1];
    const noir = createNoirRuntime({
      Noir,
      Backend: UltraHonkBackend,
      encode: (b) => Buffer.from(b).toString('base64'),
      decode: (s) => new Uint8Array(Buffer.from(s, 'base64')),
    });
    const registry = createEngineRegistry([noir, ...circomBrowsers], ['prove', 'verify']);
    const local = async (proof, expected) => {
      const r = await fetch(address + (expected ? '/verify-with-context' : '/verify'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Clair-Local-Token': token },
        body: JSON.stringify(expected ? { format: 'clair-check/1', proof, expected } : proof),
      });
      const result = await r.json();
      expect(r.ok, JSON.stringify(result.error)).toBe(true);
      return result;
    };
    const { manifest } = small;
    const context = {
      moduleId: 'vat',
      moduleVersion: 2,
      requestId: 'request-1',
      revision: 1,
      organizationId: 'buyer',
      partnerId: 'seller',
      periodStart: manifest.periodStart,
      periodEnd: manifest.periodEnd,
      dueDate: '2026-10-10',
      parameters: { currency: 'EUR' },
      source: {
        mode: 'signed',
        issuerId: manifest.issuerId,
        keyHash: manifest.keyHash,
        ownerId: 'seller',
        independentRequired: false,
      },
    };
    const funded = await getControl('vat', 2).requestCircuit({
      capacity: 10,
      requestContext: context,
      requestContextHash: await controlContextHash(context),
    });
    let signedProof, reference;
    for (const [fixture, circuit, trust] of [
      [declared, declared.circuit, 'declared'],
      [signed, signed.circuit, 'approved'],
      [small, funded, 'approved'],
    ]) {
      const compiled = await compileCircuit(circuit);
      const envelope = await executeZkOperation(
        {
          mode: 'prove',
          circuit,
          compiled,
          values: fixture.values,
          issuers: fixture.issuers,
          ...(fixture === small ? { vatBatch: fixture.batch } : { royaltyBatch: fixture.lot }),
        },
        registry,
      );
      const direct = await executeZkOperation(
        { mode: 'verify', compiled, envelope, issuers: trusted.issuers },
        registry,
      );
      const report = await controlVerdict(envelope, direct, trusted);
      expect(report).toMatchObject({
        valid: true,
        trust,
        context: 'unchecked',
        cents: fixture === small ? fixture.values.sales_vat - fixture.values.credit_vat : 30000,
      });
      const result = await local(envelope);
      expect(result.valid).toBe(true);
      // The registry export times can differ. The other fields must be identical.
      const { observation, ...fields } = report;
      expect(result.report).toMatchObject(fields);
      if (fixture === signed) {
        expect(observation).toContain(fixture.issuer.name);
        signedProof = envelope;
        reference = expectedContextFile(circuit.royalties.requestContextHash);
        expect(
          await local(envelope, expectedContextFile(declared.circuit.royalties.requestContextHash)),
        ).toMatchObject({
          valid: false,
          report: { proofValid: true, trust, context: 'different' },
        });
      }
    }
    const { publicKey, signature: _signature, ...payload } = f.attestation;
    const publicAttestation = await signAttestation(
      { ...payload, format: 'clair-attestation/1' },
      f.keys.privateKey,
      publicKey,
    );
    for (const [engine, isPrivate] of [
      [ENGINE, false],
      [PLONK_ENGINE, false],
      [FFLONK_ENGINE, false],
      [ENGINE, true],
    ]) {
      const circuit = structuredClone(f.circuit);
      circuit.engine = engine;
      if (!isPrivate) {
        circuit.inputs[0].visibility = 'public';
        delete circuit.inputs[0].attestation.publicKey;
      }
      const attestations = [
        { inputId: 'income', attestation: isPrivate ? f.attestation : publicAttestation },
      ];
      const compiled = await compileCircuit(circuit);
      const envelope = await executeZkOperation(
        {
          mode: 'prove',
          circuit,
          engine,
          values: f.values,
          attestations,
          issuers: f.issuers,
          compiled,
        },
        registry,
      );
      if (!isPrivate) {
        const r = await fetch(address + '/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Clair-Local-Token': token },
          body: JSON.stringify(envelope),
        });
        const result = await r.json();
        expect(result, engine).toMatchObject({
          valid: true,
          result: true,
          sources: [{ approved: true, signatureValid: true }],
        });
      } else {
        browser = await chromium.launch({ headless: true });
        const page = await browser.newPage(),
          remote = [];
        await page.route('**/*', (route) => {
          if (route.request().url().startsWith(address)) return route.continue();
          remote.push(route.request().url());
          return route.abort();
        });
        await page.goto(address);
        await page.getByLabel('Fichier de preuve .clair').setInputFiles({
          name: 'private.preuve.clair',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify(envelope)),
        });
        await page.getByRole('button', { name: 'Vérifier la preuve', exact: true }).click();
        await expect
          .poll(
            () =>
              page
                .getByRole('heading', { name: 'Preuve valide selon le registre téléchargé' })
                .count(),
            { timeout: 90000 },
          )
          .toBe(1);
        expect(await page.locator('#sources').textContent()).toContain(
          'Clé présente dans le registre téléchargé',
        );
        expect(await page.locator('#values').textContent()).not.toContain(String(f.values.income));
        expect(remote).toEqual([]);
        await page.screenshot({
          path: resolve('test-results/offline-private-verified.png'),
          fullPage: true,
        });
        for (const [selector, name, value] of [
          ['#proof', 'preuve.clair', signedProof],
          ['#context-file', 'demande.clair', reference],
        ]) {
          await page.locator(selector).setInputFiles({
            name,
            mimeType: 'application/json',
            buffer: Buffer.from(JSON.stringify(value)),
          });
        }
        await page.locator('#verify').click();
        await expect
          .poll(() => page.locator('#control-report').textContent(), { timeout: 60000 })
          .toContain('correspond à la demande attendue');
        expect(await page.locator('#control-report').textContent()).toContain('Signature valide');
        expect(remote).toEqual([]);
        const bad = structuredClone(envelope);
        bad.privateAttestations[0].expiresAt = new Date(
          Date.parse(bad.privateAttestations[0].expiresAt) + 1000,
        ).toISOString();
        bad.publicInputs[3] = '0x' + Date.parse(bad.privateAttestations[0].expiresAt).toString(16);
        const tampered = await fetch(address + '/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Clair-Local-Token': token },
          body: JSON.stringify(bad),
        });
        expect((await tampered.json()).valid).toBe(false);
      }
    }

    const vatBatch = v.batch,
      compiled = await compileCircuit(v.circuit);
    const vatProof = await executeZkOperation(
      {
        mode: 'prove',
        circuit: v.circuit,
        compiled,
        values: v.values,
        vatBatch,
        issuers: v.issuers,
      },
      registry,
    );
    const vatResponse = await fetch(address + '/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Clair-Local-Token': token },
      body: JSON.stringify(vatProof),
    });
    const vatResult = await vatResponse.json();
    expect(vatResult).toMatchObject({
      valid: true,
      vatManifest: {
        format: 'clair-vat-manifest/2',
        companyId: 'FR00000000000',
        count: 500,
        documentsRoot: v.batch.manifest.documentsRoot,
      },
      sources: [{ valid: true }],
    });
    expect(JSON.stringify(vatResult)).not.toContain('netCents');

    expect(errors).not.toContain('Downloading CRS');
  } finally {
    await browser?.close();
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const exit = once(child, 'exit');
      child.kill();
      await exit;
    }
    await online.close();
    await temp.close();
  }
}, 540000);
