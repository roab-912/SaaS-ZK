import { test, expect } from 'vitest';
import { Noir } from '@noir-lang/noir_js';
import { createNoirNode } from '../zk/noir/node.mjs';
import { executeZkOperation } from '../zk/operations.mjs';
import { createEngineRegistry } from '../zk/registry.mjs';
import { createRepository } from '../server/repository.mjs';
import { createCompiler } from '../server/compiler.mjs';
import { buildRoyaltyCircuit } from '../shared/royalties-circuit.mjs';
import { royaltyFixture, royaltyTestLines } from './helpers/royalties.mjs';
import { serverFixture } from './helpers/server.mjs';

test(
  'real funded proofs, isolated periods, revocation, retries and human review',
  { timeout: 600000 },
  async () => {
    const compiler = createCompiler();
    let duringCheck;
    const f = await serverFixture({
      compiler: {
        ...compiler,
        async compile(...args) {
          const compiled = await compiler.compile(...args);
          duringCheck?.();
          return compiled;
        },
      },
    });
    try {
      const repo = createRepository(f.db);
      const a = await f.account(),
        b = await f.account('bob@example.test'),
        supplier = await f.account('supplier@example.test'),
        manager = await f.account('manager@example.test');
      const post = async (path, who, body, status = 200) => {
        const response = await f.request(path, { body, cookie: who.cookie });
        const result = await response.json();
        expect(response.status, result.error).toBe(status);
        return result;
      };
      const get = async (path, who) => (await f.request(path, { cookie: who.cookie })).json();
      const now = Date.now(),
        today = new Date(now).toISOString().slice(0, 10);
      const registry = createEngineRegistry(
        [createNoirNode({ Noir, crsPath: process.env.CLAIR_TEST_CRS_PATH })],
        ['prove', 'verify'],
      );
      let first, previous;
      for (const owner of [a, b]) {
        const signed = owner === a;
        if (!signed) f.activate(supplier.cookie);
        const before = await get('/session', supplier);
        const fixture = await royaltyFixture(
          signed
            ? { mode: 'signed' }
            : {
                productReference: 'SKU-C',
                rateBps: 200,
                lines: royaltyTestLines.map((line) => ({
                  ...line,
                  productReference:
                    line.productReference === 'SKU-A' ? 'SKU-C' : line.productReference,
                })),
              },
        );
        const { issuer, lot, values, issuers } = fixture;
        const config = fixture.circuit.royalties;
        const org = repo.createOrganization(signed ? 'A' : 'B', owner.user.id).id;
        const period = repo.grantPilot(
          org,
          {
            quote: 'pilot',
            starts: '2026-01-01',
            ends: today,
            units: 4,
            seats: 3,
            modules: ['royalties'],
          },
          owner.user.id,
          now,
        );
        repo.activatePilot(org, period, owner.user.id, now);
        repo.setMember(org, manager.user.id, 'manager');
        if (signed) {
          repo.saveIssuer(issuer);
          repo.setOrganizationSource(org, issuer.id, true);
        }
        const root = '/organizations/' + org;
        const balance = async (reserved, consumed) =>
          expect((await get(root, owner)).periods[0]).toMatchObject({
            available: 3,
            reserved,
            consumed,
          });
        const draft = {
          module: 'royalties',
          partner: config.requestContext.partnerId,
          contact: supplier.user.email,
          periodStart: config.periodStart,
          periodEnd: config.periodEnd,
          dueDate: today,
          sourceMode: config.sourceMode,
          ...(issuer ? { issuer: issuer.id } : {}),
          parameters: { ...config.requestContext.parameters, contractId: signed ? 'A-1' : 'B-1' },
          requiredDocuments: ['UBL'],
        };
        const { id } = await post(root + '/drafts', owner, draft, 201);
        const path = root + '/requests/' + id;
        const sent = await post(path + '/send', owner, {}, 201);
        await post('/invitations/' + sent.invitation.id + '/accept', supplier, {
          company: draft.partner,
          secret: sent.invitation.secret,
        });
        const funding = { requestId: id, revision: 1 };
        const requestContext = {
          ...config.requestContext,
          organizationId: org,
          requestId: id,
          dueDate: today,
          parameters: draft.parameters,
        };
        const circuit = await buildRoyaltyCircuit({
          ...config,
          contractId: draft.parameters.contractId,
          requestContext,
          requestId: id,
          requestContextHash: sent.contextHash,
        });
        await balance(1, 0);
        await post('/circuits', supplier, { funding, circuit });
        await post('/prover/authorize', owner, { funding }, 404);
        await post('/prover/authorize', supplier, { funding });
        const compiled = await compiler.compile(circuit);
        const envelope = await executeZkOperation(
          { mode: 'prove', compiled, circuit, values, royaltyBatch: lot, issuers },
          registry,
        );
        await post('/prover/finish', supplier, { funding });
        await post('/proofs', supplier, { funding, envelope, lines: [] }, 400);
        if (!signed) {
          const bytes = Buffer.from(envelope.proof, 'base64');
          bytes[bytes.length - 1] ^= 1;
          await post(
            '/proofs',
            supplier,
            { funding, envelope: { ...envelope, proof: bytes.toString('base64') } },
            422,
          );
          await balance(1, 0);
        }
        if (previous) await post('/proofs', supplier, { funding, envelope: previous }, 409);
        previous = envelope;
        if (signed) {
          repo.setOrganizationSource(org, issuer.id, false);
          await post('/proofs', supplier, { funding, envelope }, 409);
          repo.setOrganizationSource(org, issuer.id, true);
          await post(
            '/proofs',
            supplier,
            {
              funding,
              envelope: {
                ...envelope,
                royaltyManifest: { ...envelope.royaltyManifest, signature: 'A'.repeat(86) },
              },
            },
            422,
          );
        }
        const submit = () => post('/proofs', supplier, { funding, envelope });
        const [receipt, duplicate] = await Promise.all([submit(), submit()]);
        expect(duplicate).toEqual(receipt);
        expect(receipt).toMatchObject({ units: 0, sourceMode: draft.sourceMode });
        await balance(1, 0);
        expect((await get(root, owner)).requests[0]).not.toHaveProperty('report');
        await post(path + '/proof', owner, { revision: 1 }, 409);
        const confirm = { revision: 1, confirmUnits: 1 };
        await post(path + '/verify', supplier, confirm, 404);
        await post(path + '/verify', owner, { revision: 2, confirmUnits: 1 }, 409);
        await post(path + '/verify', owner, { revision: 1 }, 400);
        if (signed) {
          duringCheck = () => repo.setOrganizationSource(org, issuer.id, false);
          await post(path + '/verify', owner, confirm, 409);
          duringCheck = undefined;
          await balance(1, 0);
          repo.setOrganizationSource(org, issuer.id, true);
        }
        const verify = (who) => post(path + '/verify', who, confirm);
        const [report, replay] = await Promise.all([verify(owner), verify(manager)]);
        expect(report).toEqual(replay);
        expect(report.id).not.toBe(receipt.id);
        expect(report).toMatchObject({
          amountCents: signed ? 30000 : 20000,
          units: 1,
          periodId: period,
          proofHash: receipt.proofHash,
        });
        const file = await post(path + '/proof', owner, { revision: 1 });
        expect(JSON.stringify(file)).not.toContain('netCents');
        expect(
          (
            await executeZkOperation(
              { mode: 'verify', compiled, envelope: file, issuers },
              registry,
            )
          ).valid,
        ).toBe(true);
        if (signed) {
          expect((await get(root, owner)).requests[0]).toMatchObject({
            delivery: { sourceApproved: true },
            currentSource: 'approved',
          });
          repo.setOrganizationSource(org, issuer.id, false);
          expect((await get(root, owner)).requests[0]).toMatchObject({
            delivery: { sourceApproved: true },
            currentSource: 'withdrawn',
          });
          repo.saveIssuer({ ...issuer, approved: false });
          expect((await get(root, owner)).requests[0]).toMatchObject({
            delivery: { sourceApproved: true },
            currentSource: 'revoked',
          });
        }
        expect(await verify(owner)).toEqual(report);
        await post(path + '/review', owner, {
          revision: 1,
          action: 'clarify',
          message: 'Confirmer ?',
        });
        await post('/received-requests/' + id + '/reply', supplier, {
          revision: 1,
          message: 'Oui',
        });
        await post(path + '/review', owner, { revision: 1, action: 'accept' });
        expect((await get(root, owner)).requests[0].reviews.map((r) => r.action)).toEqual([
          'clarify',
          'reply',
          'accept',
        ]);
        await balance(0, 1);
        expect((await get('/session', supplier)).usage).toEqual(before.usage);
        expect(await get('/circuits', supplier)).toEqual([]);
        expect(await get('/proofs', supplier)).toEqual([]);
        if (signed) first = root;
        else {
          await post(
            first + '/requests/' + report.requestId + '/proof',
            owner,
            { revision: 1 },
            404,
          );
          expect((await get(first, a)).periods[0]).toMatchObject({
            reserved: 0,
            consumed: 1,
            available: 3,
          });
          const linked = await post(
            root + '/drafts',
            owner,
            { ...draft, previousRequest: id },
            201,
          );
          expect((await get(root, owner)).requests[0]).toMatchObject({
            id: linked.id,
            previous_request: id,
            state: 'draft',
            revision: 2,
          });
          await post(root + '/requests/' + linked.id + '/send', owner, {}, 409);
          await balance(0, 1);
          // Real deliveries with the same private data but a new proof for each revision.
          for (const action of ['cancel', 'expire']) {
            const next =
              action === 'cancel'
                ? linked
                : await post(root + '/drafts', owner, { ...draft, previousRequest: id }, 201);
            const nextPath = root + '/requests/' + next.id;
            const invite = await post(nextPath + '/send', owner, { confirmUnits: 1 }, 201);
            await post('/invitations/' + invite.invitation.id + '/accept', supplier, {
              company: draft.partner,
              secret: invite.invitation.secret,
            });
            const funding = { requestId: next.id, revision: invite.revision };
            const linkedCircuit = await buildRoyaltyCircuit({
              ...config,
              ...funding,
              contractId: draft.parameters.contractId,
              requestContext: { ...requestContext, ...funding },
              requestContextHash: invite.contextHash,
            });
            const envelope = await executeZkOperation(
              {
                mode: 'prove',
                compiled: await compiler.compile(linkedCircuit),
                circuit: linkedCircuit,
                values,
                royaltyBatch: lot,
                issuers,
              },
              registry,
            );
            const delivered = await post('/proofs', supplier, { funding, envelope });
            expect(delivered.verifyUntil - delivered.at).toBe(30 * 86400000);
            expect(
              repo.organizationWorkspace(org, owner.user.id, delivered.verifyUntil - 1).periods[0]
                .reserved,
            ).toBe(1);
            duringCheck = () =>
              action === 'cancel'
                ? repo.cancelControl(org, next.id, owner.user.id, Date.now())
                : repo.organizationWorkspace(org, owner.user.id, delivered.verifyUntil);
            await post(
              nextPath + '/verify',
              manager,
              { revision: invite.revision, confirmUnits: 1 },
              409,
            );
            duringCheck = undefined;
            await balance(0, 1);
            const closed = (await get(root, owner)).requests.find((r) => r.id === next.id);
            expect(closed.state).toBe(action === 'cancel' ? 'cancelled' : 'expired');
            expect(closed.delivery).toEqual(delivered);
            expect(closed.report).toBeUndefined();
          }
        }
      }
    } finally {
      await f.close();
    }
  },
);
