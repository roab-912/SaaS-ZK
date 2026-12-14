import { test, expect } from 'vitest';
import { Noir } from '@noir-lang/noir_js';
import { UltraHonkBackend } from '@aztec/bb.js';
import { royaltyFixture } from './helpers/royalties.mjs';
import { compileNoir } from '../zk/noir/compiler.mjs';
import { createNoirRuntime, normalizeInputs } from '../zk/noir/runtime.mjs';
import { royaltyWitness } from '../zk/noir/royalties-runtime.mjs';
import { createEngineRegistry } from '../zk/registry.mjs';
import { contextField, parseProof } from '../shared/proof.mjs';
import { executeZkOperation } from '../zk/operations.mjs';

class TestBackend extends UltraHonkBackend {
  constructor(bytecode, options) {
    super(bytecode, { ...options, crsPath: process.env.CLAIR_TEST_CRS_PATH });
  }
}

const makeRegistry = () =>
  createEngineRegistry(
    [
      createNoirRuntime({
        Noir,
        Backend: TestBackend,
        encode: (bytes) => Buffer.from(bytes).toString('base64'),
        decode: (value) => new Uint8Array(Buffer.from(value, 'base64')),
      }),
    ],
    ['prove', 'verify'],
  );

test(
  'signed royalty proof uses real Noir and UltraHonk, hides invoice rows and rejects padding or signature changes',
  { timeout: 600000 },
  async () => {
    const fixture = await royaltyFixture({ mode: 'signed' });
    const compiled = await compileNoir(fixture.circuit);
    const registry = makeRegistry();

    const privateWitness = await royaltyWitness(fixture.lot, fixture.circuit.royalties.capacity);
    const noir = new Noir(compiled.artifact);
    const params = {
      context: contextField(compiled.hash),
      ...normalizeInputs(fixture.circuit, fixture.values),
      ...privateWitness,
      result: true,
    };
    await noir.execute(params);
    const paddedRows = structuredClone(privateWitness.rows);
    paddedRows[3][2] = '1';
    await expect(
      Promise.resolve().then(() => noir.execute({ ...params, rows: paddedRows })),
    ).rejects.toThrow();
    const editedRows = structuredClone(privateWitness.rows);
    editedRows[0][2] = String(Number(editedRows[0][2]) + 1);
    await expect(
      Promise.resolve().then(() => noir.execute({ ...params, rows: editedRows })),
    ).rejects.toThrow();

    const proof = await executeZkOperation(
      {
        mode: 'prove',
        circuit: fixture.circuit,
        compiled,
        values: fixture.values,
        royaltyBatch: fixture.lot,
        issuers: fixture.issuers,
      },
      registry,
    );
    expect(
      await executeZkOperation(
        { mode: 'verify', envelope: proof, compiled, issuers: fixture.issuers },
        registry,
      ),
    ).toMatchObject({ valid: true, proofValid: true });
    expect(proof.publicData.find((item) => item.id === 'royalty_amount_cents').value).toBe(30000);
    for (const change of [{ in_4: '301' }, { in_5: '30001' }, { in_7: false }, { context: '0x1' }])
      await expect(noir.execute({ ...params, ...change })).rejects.toThrow();
    expect(() => parseProof({ ...proof, royaltyManifest: null })).toThrow();
    expect(JSON.stringify(proof)).not.toContain('lineId');
    expect(JSON.stringify(proof)).not.toContain('inv-1');
    expect(JSON.stringify(proof)).not.toContain('netCents');

    const invalidSignature = structuredClone(proof);
    invalidSignature.royaltyManifest.signature = 'A'.repeat(86);
    const invalidSource = await executeZkOperation(
      { mode: 'verify', envelope: invalidSignature, compiled, issuers: fixture.issuers },
      registry,
    );
    expect(invalidSource).toMatchObject({ valid: false, proofValid: true });

    const alteredAmount = structuredClone(proof);
    alteredAmount.publicInputs[7] = '0x1';
    expect(() => parseProof(alteredAmount)).toThrow();
    alteredAmount.publicData.find((item) => item.id === 'royalty_amount_cents').value = 1;
    expect(
      (
        await executeZkOperation(
          { mode: 'verify', envelope: alteredAmount, compiled, issuers: fixture.issuers },
          registry,
        )
      ).valid,
    ).toBe(false);
  },
);

test(
  'royalty examples produce real proofs matching an independent cents calculation',
  { timeout: 600000 },
  async () => {
    const invoice = (documentId, productReference, netCents, lineId = '1') => ({
      documentId,
      lineId,
      kind: 'sale',
      date: '2026-09-01',
      productReference,
      netCents,
    });
    const credit = (documentId, productReference, netCents, creditReference = 'inv') => ({
      documentId,
      lineId: '1',
      kind: 'credit',
      date: '2026-09-30',
      productReference,
      netCents,
      creditReference,
    });
    const cases = [
      {
        name: 'A 100 EUR less a B 25 EUR credit',
        lines: [
          invoice('inv', 'SKU-A', 10000),
          invoice('inv', 'SKU-B', 5000, '2'),
          credit('cn', 'SKU-B', 2500),
        ],
        cents: 300,
        negative: false,
      },
      { name: 'B alone', lines: [invoice('inv', 'SKU-B', 10000)], cents: 0, negative: false },
      {
        name: 'a 100 EUR A credit',
        lines: [credit('cn', 'SKU-A', 10000)],
        cents: 300,
        negative: true,
      },
      {
        name: 'a 0.50 EUR A sale',
        lines: [invoice('inv', 'SKU-A', 50)],
        cents: 2,
        negative: false,
      },
      { name: 'a 0.50 EUR A credit', lines: [credit('cn', 'SKU-A', 50)], cents: 2, negative: true },
      {
        name: 'two 0.50 EUR A sales',
        lines: [invoice('inv-1', 'SKU-A', 50), invoice('inv-2', 'SKU-A', 50)],
        cents: 3,
        negative: false,
      },
    ];
    const first = await royaltyFixture({ lines: cases[0].lines });
    const compiled = await compileNoir(first.circuit);
    const registry = makeRegistry();
    for (const scenario of cases) {
      const fixture = await royaltyFixture({ lines: scenario.lines });
      const base = scenario.lines.reduce(
        (sum, line) =>
          line.productReference === 'SKU-A'
            ? sum + (line.kind === 'credit' ? -line.netCents : line.netCents)
            : sum,
        0,
      );
      const referenceCents = Math.floor((Math.abs(base) * 300 + 5000) / 10000);
      expect(
        { amount: referenceCents, negative: base < 0 && referenceCents !== 0 },
        scenario.name,
      ).toEqual({
        amount: scenario.cents,
        negative: scenario.negative,
      });
      const proof = await executeZkOperation(
        {
          mode: 'prove',
          circuit: fixture.circuit,
          compiled,
          values: fixture.values,
          royaltyBatch: fixture.lot,
        },
        registry,
      );
      expect(proof.publicData.find((field) => field.id === 'royalty_amount_cents')?.value).toBe(
        referenceCents,
      );
      expect(proof.publicData.find((field) => field.id === 'royalty_negative')?.value).toBe(
        base < 0 && referenceCents !== 0,
      );
    }
  },
);

test('the measured 50-line pilot circuit generates a real proof', { timeout: 600000 }, async () => {
  const lines = Array.from({ length: 50 }, (_, index) => ({
    documentId: 'invoice-' + index,
    lineId: '1',
    kind: 'sale',
    date: '2026-09-01',
    productReference: 'SKU-A',
    netCents: 10000,
  }));
  const fixture = await royaltyFixture({ lines, mode: 'signed' });
  expect(fixture.circuit.royalties.capacity).toBe(50);
  const started = performance.now();
  const compiled = await compileNoir(fixture.circuit);
  const proof = await executeZkOperation(
    {
      mode: 'prove',
      circuit: fixture.circuit,
      compiled,
      values: fixture.values,
      royaltyBatch: fixture.lot,
      issuers: fixture.issuers,
    },
    makeRegistry(),
  );
  expect(
    (
      await executeZkOperation(
        { mode: 'verify', envelope: proof, compiled, issuers: fixture.issuers },
        makeRegistry(),
      )
    ).valid,
  ).toBe(true);
  const elapsedMs = Math.round(performance.now() - started);
  expect(proof.publicData.find((field) => field.id === 'royalty_amount_cents')?.value).toBe(15000);
  expect(proof.publicData.find((field) => field.id === 'line_count')?.value).toBe(50);
  if (process.env.CLAIR_TEST_PROGRESS)
    console.log({
      capacity: 50,
      elapsedMs,
      rssBytes: process.memoryUsage().rss,
      maxRss: process.resourceUsage().maxRSS,
      maxRssUnit: 'KiB',
    });
});

test(
  'the maximum public amount proves without truncation and the next cent is rejected',
  { timeout: 120000 },
  async () => {
    const options = (netCents) => ({
      rateBps: 10000,
      lines: [
        {
          documentId: 'sale',
          lineId: '1',
          kind: 'sale',
          date: '2026-09-01',
          productReference: 'SKU-A',
          netCents,
        },
        {
          documentId: 'other',
          lineId: '1',
          kind: 'sale',
          date: '2026-09-01',
          productReference: 'SKU-B',
          netCents: 1000000000000,
        },
      ],
    });
    const max = 2 ** 32 - 1;
    const { circuit, values, lot } = await royaltyFixture(options(max));
    await expect(royaltyFixture(options(max + 1))).rejects.toThrow(/borne publique/);
    const compiled = await compileNoir(circuit);
    const registry = makeRegistry();
    const envelope = await executeZkOperation(
      { mode: 'prove', circuit, compiled, values, royaltyBatch: lot },
      registry,
    );
    expect(envelope.publicData.find((item) => item.id === 'royalty_amount_cents').value).toBe(max);
    expect((await executeZkOperation({ mode: 'verify', compiled, envelope }, registry)).valid).toBe(
      true,
    );
  },
);

test('an explicitly signed empty period proves a zero amount', { timeout: 120000 }, async () => {
  const { circuit, values, lot, issuers } = await royaltyFixture({ mode: 'signed', lines: [] });
  const compiled = await compileNoir(circuit);
  const registry = makeRegistry();
  const proof = await executeZkOperation(
    { mode: 'prove', circuit, compiled, values, royaltyBatch: lot, issuers },
    registry,
  );
  expect(proof.publicData.find((x) => x.id === 'royalty_amount_cents').value).toBe(0);
  expect(
    (await executeZkOperation({ mode: 'verify', envelope: proof, compiled, issuers }, registry))
      .valid,
  ).toBe(true);
});
