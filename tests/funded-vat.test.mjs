import { test, expect } from 'vitest';
import { Noir } from '@noir-lang/noir_js';
import { createNoirNode } from '../zk/noir/node.mjs';
import { executeZkOperation } from '../zk/operations.mjs';
import { createEngineRegistry } from '../zk/registry.mjs';
import { createCompiler } from '../server/compiler.mjs';
import { createRepository } from '../server/repository.mjs';
import { getControl, controlContextHash } from '../shared/control-catalog.mjs';
import { contextField, parseProof } from '../shared/proof.mjs';
import { buildFundedVatCircuit, matchVatManifest, validateVatBinding } from '../shared/vat.mjs';
import { serverFixture } from './helpers/server.mjs';
import { ublFixture } from './helpers/ubl.mjs';

test('funded VAT requires the agreed signed UBL closing and pins its period and key', async () => {
  const { manifest } = await ublFixture();
  const context = {
    moduleId: 'vat',
    moduleVersion: 2,
    requestId: 'A',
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
  const args = {
    capacity: 10,
    requestContext: context,
    requestContextHash: await controlContextHash(context),
  };
  const circuit = await buildFundedVatCircuit(args);
  expect(() => matchVatManifest(circuit.vat, manifest)).not.toThrow();
  for (const patch of [
    { format: 'clair-vat-manifest/1' },
    { periodStart: '2026-09-02' },
    { issuerId: 'another' },
    { keyHash: '0'.repeat(64) },
  ])
    expect(() => matchVatManifest(circuit.vat, { ...manifest, ...patch })).toThrow();
  for (const patch of [
    { source: { mode: 'declared' } },
    { moduleVersion: 1 },
    { parameters: { currency: 'USD' } },
    { requestId: 'B' },
    { revision: 2 },
  ])
    await expect(
      buildFundedVatCircuit({ ...args, requestContext: { ...context, ...patch } }),
    ).rejects.toThrow();
  circuit.vat.requestContext.partnerId = 'other';
  await expect(validateVatBinding(circuit)).rejects.toThrow();
});

test(
  'one signed closing cannot be replayed as a proof for another request, even with its public inputs rewritten',
  { timeout: 240000 },
  async () => {
    const compiler = createCompiler();
    const f = await serverFixture({ compiler });
    try {
      const repo = createRepository(f.db);
      const payer = await f.account(),
        guest = await f.account('guest@example.test');
      const { issuers, batch, values, manifest, envelope: legacy } = await ublFixture(2, true);
      const now = Date.now(),
        today = new Date(now).toISOString().slice(0, 10);
      const { id: org } = repo.createOrganization('Demandeur', payer.user.id);
      const period = repo.grantPilot(
        org,
        { quote: 'TVA', starts: '2026-01-01', ends: today, units: 4, seats: 1, modules: ['vat'] },
        payer.user.id,
        now,
      );
      repo.activatePilot(org, period, payer.user.id, now);
      repo.saveIssuer(issuers[0]);
      repo.setOrganizationSource(org, manifest.issuerId, true);
      const post = async (path, who, body, status = 200) => {
        const response = await f.request(path, { cookie: who.cookie, body });
        const data = await response.json();
        expect(response.status, data.error).toBe(status);
        return data;
      };
      const root = '/organizations/' + org;
      const prepare = async () => {
        const { id } = await post(
          root + '/drafts',
          payer,
          {
            partner: manifest.companyId,
            module: 'vat',
            contact: guest.user.email,
            periodStart: manifest.periodStart,
            periodEnd: manifest.periodEnd,
            dueDate: today,
            parameters: { currency: 'EUR' },
            sourceMode: 'signed',
            issuer: manifest.issuerId,
            requiredDocuments: ['Relevé UBL'],
          },
          201,
        );
        const path = root + '/requests/' + id;
        const sent = await post(path + '/send', payer, {}, 201);
        const accepted = await post('/invitations/' + sent.invitation.id + '/accept', guest, {
          company: manifest.companyId,
          secret: sent.invitation.secret,
        });
        expect(accepted).toMatchObject({ requestId: id, module: 'vat', version: 2 });
        const request = repo.listReceivedRequests(guest.user.id).find((r) => r.id === id);
        expect(request.requester_email).toBe(payer.user.email);
        const circuit = await getControl(request.module, request.version).requestCircuit({
          capacity: 10,
          requestContext: request.request_context,
          requestContextHash: sent.contextHash,
        });
        return { funding: { requestId: id, revision: 1 }, circuit, path };
      };
      const first = await prepare(),
        other = await prepare();
      const { circuit, funding } = first;
      const before = repo.usage(guest.user.id, today.slice(0, 7), now);
      await post('/circuits', guest, { funding, circuit: other.circuit }, 409);
      await post('/circuits', guest, { funding, circuit });
      await post('/prover/authorize', guest, { funding });
      const compiled = await compiler.compile(circuit);
      const registry = createEngineRegistry(
        [createNoirNode({ Noir, crsPath: process.env.CLAIR_TEST_CRS_PATH })],
        ['prove', 'verify'],
      );
      const proof = await executeZkOperation(
        { mode: 'prove', compiled, circuit, vatBatch: batch, values, issuers },
        registry,
      );
      expect(proof.format).toBe('clair-proof/vat-2');
      expect(JSON.stringify(proof)).not.toContain('netCents');
      expect(JSON.stringify(proof)).not.toContain(payer.user.email);
      expect(() => parseProof({ ...proof, format: legacy.format })).toThrow();
      expect(() => parseProof(legacy)).not.toThrow();
      await post('/prover/finish', guest, { funding });
      await post('/proofs', guest, { funding, envelope: legacy }, 409);
      await post('/proofs', guest, { funding: other.funding, envelope: proof }, 409);
      const second = await compiler.compile(other.circuit);
      expect(second.hash).not.toEqual(compiled.hash);
      const altered = {
        ...proof,
        circuit: other.circuit,
        circuitHash: second.hash,
        publicInputs: [contextField(second.hash), ...proof.publicInputs.slice(1)],
      };
      expect(() => parseProof(altered)).not.toThrow();
      await post('/proofs', guest, { funding: other.funding, envelope: altered }, 422);
      const receipt = await post('/proofs', guest, { funding, envelope: proof });
      expect(receipt).toMatchObject({ sourceMode: 'signed', sourceApproved: true, units: 0 });
      const workspace = () => repo.organizationWorkspace(org, payer.user.id);
      expect(workspace().periods[0]).toMatchObject({ reserved: 2, consumed: 0 });
      const report = await post(first.path + '/verify', payer, { revision: 1, confirmUnits: 1 });
      expect(report).toMatchObject({
        units: 1,
        salesCents: values.sales_vat,
        creditCents: values.credit_vat,
        invoiceCount: 2,
        amountCents: values.sales_vat - values.credit_vat,
        companyId: manifest.companyId,
      });
      expect(await post(first.path + '/verify', payer, { revision: 1, confirmUnits: 1 })).toEqual(
        report,
      );
      expect(workspace().periods[0]).toMatchObject({ reserved: 1, consumed: 1 });
      expect(repo.usage(guest.user.id, today.slice(0, 7), now)).toEqual(before);
      expect(repo.listCircuits(guest.user.id)).toEqual([]);
      expect(repo.listProofs(guest.user.id)).toEqual([]);
    } finally {
      await f.close();
    }
  },
);
