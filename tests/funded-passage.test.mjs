import { test, expect } from 'vitest';
import { z } from 'zod';
import { Noir } from '@noir-lang/noir_js';
import { generateSigningKey, signAttestation } from '../shared/attestations.mjs';
import { canonical } from '../shared/canonical.mjs';
import {
  createFundedRegistry,
  controlRegistry,
  controlContextHash,
} from '../shared/control-catalog.mjs';
import { ENGINE } from '../shared/engines.mjs';
import { createRepository } from '../server/repository.mjs';
import { createCompiler } from '../server/compiler.mjs';
import { createNoirNode } from '../zk/noir/node.mjs';
import { executeZkOperation } from '../zk/operations.mjs';
import { createEngineRegistry } from '../zk/registry.mjs';
import { serverFixture } from './helpers/server.mjs';

// Synthetic local grid. One signature binds the two coordinates and the minute
// to one device pseudonym (the hidden attestation UUID) and one request.
const point = z.int().min(0).max(1023);
const minute = z.int().min(0).max(1439);
const event = z.strictObject({ x: point, y: point, minute });
function pack(raw) {
  const e = event.parse(raw);
  return e.x + 1024 * e.y + 1048576 * e.minute;
}
function passage(issuer) {
  function requestCircuit({ requestContext: ctx, requestContextHash: hash }) {
    const value = { kind: 'input', id: 'event' };
    const n = (value) => ({ kind: 'constant', type: 'number', value });
    const op = (op, ...args) => ({ kind: 'op', op, args });
    const inside = (v, lo, hi) => op('and', op('gte', v, n(lo)), op('lt', v, n(hi)));
    const p = ctx.parameters;
    return {
      version: 2,
      engine: ENGINE,
      name: 'Passage sur un créneau convenu',
      description: hash,
      inputs: [
        {
          id: 'event',
          type: 'number',
          label: 'Pointage',
          visibility: 'private',
          source: 'signed',
          attestation: {
            issuerId: ctx.source.issuerId,
            keyHash: ctx.source.keyHash,
            claim: 'p' + hash.slice(0, 63),
            publicKey: issuer.jwk,
          },
        },
      ],
      root: op(
        'and',
        inside(op('div', value, n(1048576)), p.start, p.end),
        op(
          'and',
          inside(op('mod', value, n(1024)), p.left, p.right),
          inside(op('mod', op('div', value, n(1024)), n(1024)), p.bottom, p.top),
        ),
      ),
    };
  }
  return Object.freeze({
    id: 'passage',
    version: 1,
    title: 'Passage sur un créneau convenu',
    question: 'Un pointage a-t-il été enregistré dans la zone et le créneau convenus ?',
    importGuide: 'Choisir un événement de la source fictive.',
    privateFormat: 'test-point/1',
    sourceModes: ['signed'],
    publicFields: ['recorded'],
    resultKind: 'boolean',
    parameters: z
      .strictObject({
        start: minute,
        end: minute,
        left: point,
        right: point,
        bottom: point,
        top: point,
      })
      .refine((p) => p.start < p.end && p.left < p.right && p.bottom < p.top),
    requestCircuit,
    matchesRequest: (circuit, ctx, hash) =>
      ctx.periodStart === ctx.periodEnd &&
      ctx.source.issuerId === issuer.id &&
      canonical(circuit) ===
        canonical(requestCircuit({ requestContext: ctx, requestContextHash: hash })),
    validateBinding(circuit) {
      if (circuit.engine !== ENGINE) throw Error('Moteur incompatible.');
    },
    receiptFields: (_fields, result) => ({ recorded: result }),
  });
}

test('the passage fixture is never available to a normal client or to an uploaded definition', () => {
  expect(controlRegistry.ids).toEqual(['vat', 'royalties']);
  expect(() => controlRegistry.getControl('passage', 1)).toThrow();
  expect(() => createFundedRegistry([{ id: 'vat' }])).toThrow();
  expect(() => createFundedRegistry([{ id: 'passage' }])).toThrow();
  expect(() => pack({ x: 1024, y: 3, minute: 12 })).toThrow();
});
test(
  'synthetic signed passage uses the funded journey, a real private signature, and a single ledger entry',
  { timeout: 360000 },
  async () => {
    const keys = await generateSigningKey();
    const issuer = {
      id: 'synthetic-device',
      name: 'Boîtier fictif',
      approved: true,
      jwk: keys.publicKey,
    };
    const module = passage(issuer);
    const controls = createFundedRegistry([module]);
    const compiler = createCompiler();
    const app = await serverFixture({ controlRegistry: controls, compiler });
    try {
      const repo = createRepository(app.db, controls);
      const payer = await app.account(),
        guest = await app.account('guest@example.test');
      const now = Date.now(),
        today = new Date(now).toISOString().slice(0, 10);
      const org = repo.createOrganization('Service fictif', payer.user.id).id;
      const period = repo.grantPilot(
        org,
        { quote: 'demo', starts: today, ends: today, units: 2, seats: 1, modules: ['passage'] },
        payer.user.id,
        now,
      );
      repo.activatePilot(org, period, payer.user.id, now);
      repo.saveIssuer(issuer);
      repo.setOrganizationSource(org, issuer.id, true);
      const root = '/organizations/' + org;
      async function post(who, path, body, status = 200) {
        const response = await app.request(path, { body, cookie: who.cookie });
        const data = await response.json();
        expect(response.status, data.error).toBe(status);
        return data;
      }
      const prepare = async () => {
        const { id } = await post(
          payer,
          root + '/drafts',
          {
            module: 'passage',
            partner: 'Équipe A',
            contact: guest.user.email,
            periodStart: today,
            periodEnd: today,
            dueDate: today,
            issuer: issuer.id,
            sourceMode: 'signed',
            requiredDocuments: ['Pointage'],
            parameters: { start: 480, end: 540, left: 100, right: 200, bottom: 300, top: 400 },
          },
          201,
        );
        const path = root + '/requests/' + id;
        const { invitation, contextHash } = await post(payer, path + '/send', {}, 201);
        await post(guest, '/invitations/' + invitation.id + '/accept', {
          company: 'Équipe A',
          secret: invitation.secret,
        });
        const ctx = repo
          .listReceivedRequests(guest.user.id)
          .find((r) => r.id === id).request_context;
        expect(await controlContextHash(ctx, controls.getControl)).toBe(contextHash);
        const circuit = module.requestCircuit({
          requestContext: ctx,
          requestContextHash: contextHash,
        });
        return { funding: { requestId: id, revision: 1 }, circuit, path };
      };
      const { circuit, funding, path } = await prepare(),
        other = await prepare();
      await post(guest, '/circuits', { funding, circuit });
      await post(
        guest,
        '/circuits',
        { funding, circuit: { ...circuit, description: 'other' } },
        409,
      );
      await post(guest, '/prover/authorize', { funding });
      const compiled = await compiler.compile(circuit);
      const engines = createEngineRegistry(
        [createNoirNode({ Noir, crsPath: process.env.CLAIR_TEST_CRS_PATH })],
        ['prove', 'verify'],
      );
      const device = crypto.randomUUID();
      const prove = async (e, alter = false) => {
        const value = pack(e);
        const attestation = await signAttestation(
          {
            format: 'clair-attestation/2',
            id: device,
            issuerId: issuer.id,
            keyHash: keys.keyHash,
            claim: circuit.inputs[0].attestation.claim,
            type: 'number',
            value,
            issuedAt: new Date(now).toISOString(),
            expiresAt: new Date(now + 86400000).toISOString(),
          },
          keys.privateKey,
          keys.publicKey,
        );
        if (alter) attestation.signature = 'A'.repeat(86);
        const proof = await executeZkOperation(
          {
            mode: 'prove',
            circuit,
            compiled,
            values: { event: value },
            issuers: [issuer],
            attestations: [{ inputId: 'event', attestation }],
          },
          engines,
        );
        expect(proof.publicData).toEqual([]);
        expect(proof.privateAttestations).toHaveLength(1);
        const json = JSON.stringify(proof);
        for (const field of [device, attestation.signature, '"value":' + value])
          expect(json).not.toContain(field);
        return proof;
      };
      const inside = { x: 153, y: 376, minute: 496 };
      await expect(prove(inside, true)).rejects.toThrow();
      for (const bad of [
        { ...inside, x: 200 },
        { ...inside, minute: 540 },
      ]) {
        const envelope = await prove(bad);
        expect(envelope.result).toBe(false);
        expect(
          (
            await executeZkOperation(
              { mode: 'verify', envelope, compiled, issuers: [issuer] },
              engines,
            )
          ).valid,
        ).toBe(true);
      }
      const envelope = await prove(inside);
      expect(envelope.result).toBe(true);
      await post(guest, '/prover/finish', { funding });
      await post(guest, '/proofs', { funding: other.funding, envelope }, 409);
      expect((await post(guest, '/proofs', { funding, envelope })).units).toBe(0);
      const check = () => post(payer, path + '/verify', { revision: 1, confirmUnits: 1 });
      const receipt = await check();
      expect(receipt).toMatchObject({ units: 1, recorded: true, sourceApproved: true });
      expect(await check()).toEqual(receipt);
      expect(repo.organizationWorkspace(org, payer.user.id).periods[0]).toMatchObject({
        reserved: 1,
        consumed: 1,
      });
      const file = await post(payer, path + '/proof', { revision: 1 });
      expect(
        (
          await executeZkOperation(
            { mode: 'verify', envelope: file, compiled, issuers: [issuer] },
            engines,
          )
        ).valid,
      ).toBe(true);
    } finally {
      await app.close();
    }
  },
);
