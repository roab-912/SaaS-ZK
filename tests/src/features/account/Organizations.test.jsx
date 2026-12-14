// @vitest-environment jsdom
import React from 'react';
import { test, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Organizations } from '../../../../src/features/account/Organizations.jsx';
import { api } from '../../../../src/lib/api.js';
vi.mock('../../../../src/lib/api.js', () => ({ api: vi.fn() }));

test('a manager switches organization and prepares a draft using its enabled module', async () => {
  const period = {
    quote: 'Q1',
    id: 'p',
    starts: '2020-01-01',
    ends: '2099-12-31',
    modules: ['royalties'],
    activated_at: 1,
    available: 2,
    reserved: 0,
    consumed: 0,
    partners: 0,
    seats: 1,
  };
  const orgs = [
    { id: 'a', name: 'Nord' },
    { id: 'b', name: 'Sud' },
  ];
  api.mockImplementation(async (path, body) => {
    if (path === '/organizations') return orgs;
    if (path === '/issuers') return [];
    if (body) return { id: 'draft' };
    return {
      periods: path.endsWith('/a') ? [] : [period],
      role: 'manager',
      sources: [],
      members: [],
      requests: [],
    };
  });
  render(<Organizations user={{ admin: false }} />);
  const u = userEvent.setup();
  await u.selectOptions(await screen.findByLabelText('Organisation active'), 'b');
  await screen.findByRole('heading', { name: 'Sud · Gestionnaire' });
  expect(screen.queryByText('Gérer les membres et les sources')).toBeNull();
  await u.type(screen.getByLabelText('Entreprise partenaire (nom ou SIREN)'), 'ACME');
  await u.type(screen.getByLabelText('Adresse du contact invité'), 'client@example.test');
  await u.type(screen.getByLabelText('Référence du contrat'), 'C-1');
  await u.type(screen.getByLabelText('Référence du produit'), 'SKU-1');
  await u.clear(screen.getByLabelText('Taux de redevance (%)'));
  await u.type(screen.getByLabelText('Taux de redevance (%)'), '8.5');
  await u.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }));
  expect(
    api.mock.calls.some(
      ([path, body]) =>
        path === '/organizations/b/drafts' &&
        expect
          .objectContaining({
            module: 'royalties',
            version: 2,
            partner: 'ACME',
            contact: 'client@example.test',
            sourceMode: 'declared',
            parameters: expect.objectContaining({
              currency: 'EUR',
              contractId: 'C-1',
              contractVersion: '1',
              productReference: 'SKU-1',
              rateBps: 850,
            }),
          })
          .asymmetricMatch(body),
    ),
  ).toBe(true);
  expect(
    await screen.findByText('Brouillon enregistré. Aucun contrôle n’a été réservé.'),
  ).toBeVisible();
});

test('a payer can copy the request context hash to check a received royalty proof', async () => {
  const contextHash = 'a'.repeat(64);
  api.mockImplementation(async (path) => {
    if (path === '/organizations') return [{ id: 'payer-org', name: 'Atelier Clair' }];
    if (path === '/issuers') return [];
    return {
      periods: [],
      role: 'manager',
      sources: [],
      members: [],
      requests: [
        {
          id: 'request-1',
          module: 'royalties',
          version: 2,
          partner: 'Maison Rive',
          contact: 'partner@example.test',
          state: 'awaitingVerification',
          context_hash: contextHash,
        },
      ],
    };
  });
  render(<Organizations user={{ admin: false }} />);
  await userEvent.click(
    await screen.findByText('Comparer une preuve à cette demande (facultatif)'),
  );
  expect(screen.getByText(contextHash)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Copier l’empreinte de cette demande' })).toBeVisible();
});
