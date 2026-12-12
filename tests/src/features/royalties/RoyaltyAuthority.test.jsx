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
import { launchProof } from '../../../../src/lib/zk-client.js';
import { createRoyaltyDraft, signRoyaltyLot, verifyRoyaltySignature } from '../../../../shared/royalties.mjs';
import { vatHex, vatTextField } from '../../../../shared/vat.mjs';

vi.mock('../../../../src/lib/api.js', () => ({ api: vi.fn() }));
vi.mock('../../../../src/lib/files.js', () => ({ download: vi.fn() }));
vi.mock('../../../../src/lib/zk-client.js', () => ({ launchProof: vi.fn() }));

const request = {
  id: 'royalty-request-id',
  module: 'royalties',
  version: 2,
  state: 'inProgress',
  organization: 'Atelier Clair',
  partner: 'FR12345678901',
  recipient_company: 'Maison Rive',
  period_start: '2026-09-01',
  period_end: '2026-09-30',
  source_mode: 'declared',
  issuer_id: null,
  parameters: {
    contractId: 'C-1',
    contractVersion: '3',
    productReference: 'SKU-A',
    rateBps: 850,
  },
  required_documents: ['Factures UBL'],
};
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
const imported = { royaltyDraft, documents: [{ name: 'invoice.xml' }], reports: [{ name: 'invoice.xml' }] };

test('declared flow imports locally, clearly labels provenance and exports only on user action', async () => {
  vi.clearAllMocks();
  api.mockImplementation(async (path) => (path === '/received-requests' ? [request] : []));
  vi.spyOn(ublImport, 'importUblFiles').mockResolvedValue(imported);
  render(<RoyaltyAuthority requestId={request.id} onBack={vi.fn()} />);
  const input = await screen.findByLabelText('Importer les factures UBL de redevances');
  fireEvent.change(input, { target: { files: [new File(['xml'], 'facture.xml')] } });
  await screen.findByText(/2 pièces · 2 lignes/);
  await userEvent.setup().click(screen.getByRole('checkbox', { name: /Je déclare ce lot complet/ }));
  await userEvent.setup().click(screen.getByRole('button', { name: 'Préparer mon lot déclaré' }));
  await screen.findByRole('heading', { name: 'Lot déclaré prêt' });
  await userEvent.setup().click(screen.getByRole('button', { name: 'Télécharger mon lot privé' }));
  expect(download.mock.lastCall[0]).toMatchObject({
    format: 'clair-royalty-lot/1',
    mode: 'declared',
    lines: royaltyDraft.lines,
  });
  expect(api.mock.calls.map(([path]) => path)).toEqual(['/received-requests', '/issuers']);
  expect(JSON.stringify(api.mock.calls)).not.toContain('SKU-A');
});

test('signed flow requires the agreed approved source, signs locally and clears the key', async () => {
  vi.stubGlobal('crypto', webcrypto);
  try {
    vi.clearAllMocks();
    const pair = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'],
    );
    const privateKey = await crypto.subtle.exportKey('jwk', pair.privateKey);
    const exported = await crypto.subtle.exportKey('jwk', pair.publicKey);
    const jwk = { kty: exported.kty, crv: exported.crv, x: exported.x, y: exported.y };
    const signedRequest = { ...request, source_mode: 'signed', issuer_id: 'cabinet-compta' };
    const issuer = { id: 'cabinet-compta', name: 'Cabinet Comptable', jwk, approved: true };
    api.mockImplementation(async (path) => (path === '/received-requests' ? [signedRequest] : [issuer]));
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
    await userEvent.setup().click(screen.getByRole('checkbox', { name: /Je certifie que toutes les ventes/ }));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Signer mon lot' }));
    await screen.findByRole('heading', { name: 'Lot signé prêt' });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Télécharger mon lot privé' }));
    const lot = download.mock.lastCall[0];
    expect(lot.mode).toBe('signed');
    expect(await verifyRoyaltySignature(lot.manifest, jwk)).toBe(true);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Recommencer avec un autre lot' }));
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
    const pair = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'],
    );
    const privateKey = await crypto.subtle.exportKey('jwk', pair.privateKey);
    const exported = await crypto.subtle.exportKey('jwk', pair.publicKey);
    const jwk = { kty: exported.kty, crv: exported.crv, x: exported.x, y: exported.y };
    const signedRequest = { ...request, source_mode: 'signed', issuer_id: 'cabinet-compta' };
    const issuer = { id: 'cabinet-compta', name: 'Cabinet Comptable', jwk, approved: true };
    api.mockImplementation(async (path) => (path === '/received-requests' ? [signedRequest] : [issuer]));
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
    await userEvent.setup().click(screen.getByRole('checkbox', { name: /Je certifie que toutes les ventes/ }));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Signer mon lot' }));
    await screen.findByRole('heading', { name: 'Lot signé prêt' });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Télécharger mon lot privé' }));
    expect(download.mock.lastCall[0].manifest).toMatchObject({
      revision: 2,
      previousCommitment: previous.manifest.commitment,
    });
  } finally {
    vi.unstubAllGlobals();
  }
});
