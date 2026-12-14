// @vitest-environment jsdom
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import * as ublImport from '../../../../src/features/vat/ubl-import.js';
import { RoyaltyAuthority } from '../../../../src/features/royalties/RoyaltyAuthority.jsx';
import { api } from '../../../../src/lib/api.js';
import { download } from '../../../../src/lib/files.js';
import { compileForEngine, launchProof } from '../../../../src/lib/zk-client.js';
import {
  createRoyaltyDraft,
  createDeclaredRoyaltyLot,
  signRoyaltyLot,
  verifyRoyaltySignature,
} from '../../../../shared/royalties.mjs';
import { vatHex, vatTextField } from '../../../../shared/vat.mjs';
import { keyFingerprint } from '../../../../shared/attestations.mjs';
import { controlContextHash } from '../../../../shared/control-catalog.mjs';

vi.mock('../../../../src/lib/api.js', () => ({ api: vi.fn() }));
vi.mock('../../../../src/lib/files.js', () => ({ download: vi.fn() }));
vi.mock('../../../../src/lib/zk-client.js', () => ({
  compileForEngine: vi.fn(),
  launchProof: vi.fn(),
}));

const request = {
  id: 'royalty-request-id',
  org_id: 'payer-org',
  revision: 1,
  context_hash: '',
  module: 'royalties',
  version: 2,
  state: 'inProgress',
  organization: 'Atelier Clair',
  partner: 'FR12345678901',
  recipient_company: 'Maison Rive',
  period_start: '2026-09-01',
  period_end: '2026-09-30',
  due_date: '2026-10-10',
  source_mode: 'declared',
  issuer_id: null,
  parameters: {
    currency: 'EUR',
    contractId: 'C-1',
    contractVersion: '3',
    productReference: 'SKU-A',
    rateBps: 850,
  },
  required_documents: ['Factures UBL'],
};

async function contextualRequest(overrides = {}, issuer) {
  const value = { ...request, ...overrides };
  value.request_context = {
    requestId: value.id,
    revision: value.revision,
    organizationId: value.org_id,
    partnerId: value.partner,
    moduleId: value.module,
    moduleVersion: value.version,
    periodStart: value.period_start,
    periodEnd: value.period_end,
    dueDate: value.due_date,
    source: issuer
      ? {
          mode: 'signed',
          issuerId: issuer.id,
          keyHash: await keyFingerprint(issuer.jwk),
          ownerId: value.partner,
          independentRequired: false,
        }
      : { mode: 'declared' },
    parameters: value.parameters,
  };
  value.context_hash = await controlContextHash(value.request_context);
  return value;
}
const royaltyDraft = createRoyaltyDraft({
  companyId: 'FR12345678901',
  periodStart: '2026-09-01',
  periodEnd: '2026-09-30',
  lines: [
    {
      documentId: 'invoice-1',
      lineId: '1',
      kind: 'sale',
      date: '2026-09-01',
      productReference: 'SKU-A',
      netCents: 120000,
    },
    {
      documentId: 'credit-1',
      lineId: '1',
      kind: 'credit',
      date: '2026-09-30',
      productReference: 'SKU-A',
      netCents: 20000,
      creditReference: 'invoice-1',
    },
  ],
});
const imported = {
  royaltyDraft,
  documents: [{ name: 'invoice.xml' }],
  reports: [{ name: 'invoice.xml' }],
};

test('declared flow checks locally and explicitly sends only a public envelope with its funding scope', async () => {
  vi.clearAllMocks();
  vi.stubGlobal('crypto', webcrypto);
  try {
    const currentRequest = await contextualRequest();
    api.mockImplementation(async (path) => (path === '/received-requests' ? [currentRequest] : []));
    vi.spyOn(ublImport, 'importUblFiles').mockResolvedValue(imported);
    compileForEngine.mockResolvedValue({ hash: 'compiled' });
    const proof = {
      publicData: [
        { id: 'royalty_amount_cents', value: 8500 },
        { id: 'royalty_negative', value: false },
      ],
    };
    launchProof
      .mockReturnValueOnce({ promise: Promise.resolve(proof), cancel: vi.fn() })
      .mockReturnValueOnce({ promise: Promise.resolve({ valid: true }), cancel: vi.fn() });
    render(<RoyaltyAuthority requestId={request.id} onBack={vi.fn()} />);
    const input = await screen.findByLabelText('Importer les factures UBL de redevances');
    fireEvent.change(input, { target: { files: [new File(['xml'], 'facture.xml')] } });
    await screen.findByText(/2 pièces · 2 lignes/);
    await userEvent
      .setup()
      .click(screen.getByRole('checkbox', { name: /Je déclare ce lot complet/ }));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Préparer mon lot déclaré' }));
    await screen.findByRole('heading', { name: 'Déclaration prête' });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Calculer ma réponse' }));
    await screen.findByRole('heading', { name: 'Votre réponse est prête' });
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Télécharger ma preuve publique' }));
    expect(download.mock.lastCall[0]).toBe(proof);
    expect(compileForEngine).toHaveBeenCalledOnce();
    expect(launchProof.mock.calls[0][0].royaltyBatch.lines).toEqual(royaltyDraft.lines);
    expect(launchProof.mock.lastCall[0].mode).toBe('verify');
    expect(api.mock.calls.map(([path]) => path)).toEqual([
      '/received-requests',
      '/issuers',
      '/circuits',
      '/prover/authorize',
      '/prover/finish',
    ]);
    api.mockResolvedValueOnce({ id: 'recu-1', at: Date.now() });
    await userEvent.click(screen.getByRole('button', { name: /Transmettre ma réponse/ }));
    expect(api.mock.lastCall).toEqual([
      '/proofs',
      { funding: { requestId: request.id, revision: 1 }, envelope: proof },
    ]);
    expect(JSON.stringify(api.mock.calls)).not.toContain('netCents');
    expect(await screen.findByText(/recu-1/)).toBeVisible();
  } finally {
    vi.unstubAllGlobals();
  }
});

test('signed flow requires the agreed approved source, signs locally and clears the key', async () => {
  vi.stubGlobal('crypto', webcrypto);
  try {
    vi.clearAllMocks();
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
      'sign',
      'verify',
    ]);
    const privateKey = await crypto.subtle.exportKey('jwk', pair.privateKey);
    const exported = await crypto.subtle.exportKey('jwk', pair.publicKey);
    const jwk = { kty: exported.kty, crv: exported.crv, x: exported.x, y: exported.y };
    const issuer = { id: 'cabinet-compta', name: 'Cabinet Comptable', jwk, approved: true };
    const signedRequest = await contextualRequest(
      { source_mode: 'signed', issuer_id: 'cabinet-compta' },
      issuer,
    );
    api.mockImplementation(async (path) =>
      path === '/received-requests' ? [signedRequest] : [issuer],
    );
    vi.spyOn(ublImport, 'importUblFiles').mockResolvedValue(imported);
    launchProof.mockReturnValue({
      promise: Promise.resolve({
        commitment: vatHex(123n),
        companyHash: await vatTextField('clair-royalty-company/1:FR12345678901'),
        blinding: vatHex(456n),
      }),
      cancel: vi.fn(),
    });
    render(<RoyaltyAuthority requestId={request.id} onBack={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText('Importer les factures UBL de redevances'), {
      target: { files: [new File(['xml'], 'facture.xml')] },
    });
    await screen.findByText(/2 pièces · 2 lignes/);
    await userEvent.setup().click(screen.getByText('Coller la clé de signature (avancé)'));
    fireEvent.change(screen.getByLabelText('Clé privée JWK de la source redevances'), {
      target: { value: JSON.stringify(privateKey) },
    });
    await userEvent
      .setup()
      .click(screen.getByRole('checkbox', { name: /Je certifie que toutes les ventes/ }));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Signer mon lot' }));
    await screen.findByRole('heading', { name: 'Lot signé prêt' });
    await userEvent.setup().click(screen.getByText('Conserver une copie privée du lot (avancé)'));
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Télécharger l’archive privée' }));
    const lot = download.mock.lastCall[0];
    expect(lot.mode).toBe('signed');
    expect(await verifyRoyaltySignature(lot.manifest, jwk)).toBe(true);
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Recommencer avec un autre lot' }));
    fireEvent.change(await screen.findByLabelText('Importer les factures UBL de redevances'), {
      target: { files: [new File(['xml'], 'facture.xml')] },
    });
    await screen.findByText(/2 pièces · 2 lignes/);
    await userEvent.setup().click(screen.getByText('Coller la clé de signature (avancé)'));
    expect(screen.getByLabelText('Clé privée JWK de la source redevances')).toHaveValue('');
    expect(JSON.stringify(api.mock.calls)).not.toContain('SKU-A');
  } finally {
    vi.unstubAllGlobals();
  }
});

test('a corrected signed lot verifies the previous file locally and links the next revision', async () => {
  vi.stubGlobal('crypto', webcrypto);
  try {
    vi.clearAllMocks();
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
      'sign',
      'verify',
    ]);
    const privateKey = await crypto.subtle.exportKey('jwk', pair.privateKey);
    const exported = await crypto.subtle.exportKey('jwk', pair.publicKey);
    const jwk = { kty: exported.kty, crv: exported.crv, x: exported.x, y: exported.y };
    const issuer = { id: 'cabinet-compta', name: 'Cabinet Comptable', jwk, approved: true };
    const signedRequest = await contextualRequest(
      { source_mode: 'signed', issuer_id: 'cabinet-compta' },
      issuer,
    );
    api.mockImplementation(async (path) =>
      path === '/received-requests' ? [signedRequest] : [issuer],
    );
    vi.spyOn(ublImport, 'importUblFiles').mockResolvedValue(imported);
    launchProof.mockReturnValue({
      promise: Promise.resolve({
        commitment: vatHex(789n),
        companyHash: await vatTextField('clair-royalty-company/1:FR12345678901'),
        blinding: vatHex(456n),
      }),
      cancel: vi.fn(),
    });
    const previous = await signRoyaltyLot({
      draft: royaltyDraft,
      commitment: {
        commitment: vatHex(123n),
        companyHash: await vatTextField('clair-royalty-company/1:FR12345678901'),
        blinding: vatHex(456n),
      },
      source: issuer,
      privateKey,
      now: Date.parse('2026-10-01T00:00:00.000Z'),
      confirmedComplete: true,
    });
    render(<RoyaltyAuthority requestId={request.id} onBack={vi.fn()} />);

    fireEvent.change(await screen.findByLabelText('Importer les factures UBL de redevances'), {
      target: { files: [new File(['xml'], 'facture.xml')] },
    });
    await screen.findByText(/2 pièces · 2 lignes/);

    const previousFile = new File([], 'precedent.clair');
    Object.defineProperty(previousFile, 'text', { value: async () => JSON.stringify(previous) });
    fireEvent.change(await screen.findByLabelText('Importer le lot signé précédent'), {
      target: { files: [previousFile] },
    });
    await screen.findByText(/Révision 1 vérifiée/);
    expect(launchProof).toHaveBeenLastCalledWith({
      mode: 'royalties-verify',
      lot: previous,
      capacity: previous.lines.length,
    });
    await userEvent.setup().click(screen.getByText('Coller la clé de signature (avancé)'));
    fireEvent.change(screen.getByLabelText('Clé privée JWK de la source redevances'), {
      target: { value: JSON.stringify(privateKey) },
    });
    await userEvent
      .setup()
      .click(screen.getByRole('checkbox', { name: /Je certifie que toutes les ventes/ }));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Signer mon lot' }));
    await screen.findByRole('heading', { name: 'Lot signé prêt' });
    await userEvent.setup().click(screen.getByText('Conserver une copie privée du lot (avancé)'));
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Télécharger l’archive privée' }));
    expect(download.mock.lastCall[0].manifest).toMatchObject({
      revision: 2,
      previousCommitment: previous.manifest.commitment,
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

test('a signed request rejects the same declared lot before compilation or delivery', async () => {
  vi.clearAllMocks();
  const signed = { ...request, source_mode: 'signed', issuer_id: 'cabinet' };
  api.mockImplementation(async (path) => (path === '/received-requests' ? [signed] : []));
  const lot = createDeclaredRoyaltyLot(royaltyDraft, { confirmed: true, now: Date.now() });
  const file = new File([], 'lot.clair');
  Object.defineProperty(file, 'text', { value: async () => JSON.stringify(lot) });
  render(<RoyaltyAuthority requestId={request.id} onBack={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText(/Reprendre avec un lot préparé/), {
    target: { files: [file] },
  });
  expect(await screen.findByText(/provenance du lot diffère/)).toBeVisible();
  expect(launchProof).not.toHaveBeenCalled();
  expect(api.mock.calls.map(([path]) => path)).toEqual(['/received-requests', '/issuers']);
});
