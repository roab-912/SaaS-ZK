// @vitest-environment jsdom
import React from 'react';
import { expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../../src/lib/api.js';
import {
  InvitationLanding,
  ReceivedRequests,
} from '../../../../src/features/account/ControlRequests.jsx';

vi.mock('../../../../src/lib/api.js', () => ({ api: vi.fn() }));

const id = 'a'.repeat(32);
const secret = 'b'.repeat(64);
const credential = id + '.' + secret;
const preview = {
  id,
  state: 'invited',
  organization: 'Atelier Clair',
  question: 'Quel montant de redevances est dû ? ',
  moduleTitle: 'Redevances sur ventes',
  module: 'royalties',
  version: 1,
  partner: 'Maison Rive',
  contact: 'supplier@example.test',
  periodStart: '2026-01-01',
  periodEnd: '2026-03-31',
  dueDate: '2026-04-15',
  free: true,
  importGuide: 'Préparez les ventes et les avoirs.',
  requiredDocuments: ['Relevé de ventes'],
  publicFields: ['currency', 'netRoyaltyCents'],
  sourceMode: 'declared',
  issuer: null,
  parameters: {},
  revision: 1,
  contextHash: 'c'.repeat(64),
};

test('invitation explains the request and opens free account sign-in for the invited address', async () => {
  api.mockResolvedValue(preview);
  const onAuthenticate = vi.fn();
  render(<InvitationLanding credential={credential} user={null} onAuthenticate={onAuthenticate} />);
  expect(await screen.findByText('RÉPONSE GRATUITE')).toBeVisible();
  expect(screen.getByText('Atelier Clair')).toBeVisible();
  expect(screen.getByText(/supplier@example.test/)).toBeVisible();
  await userEvent.setup().click(screen.getByRole('button', { name: 'Créer un compte gratuit' }));
  expect(onAuthenticate).toHaveBeenCalledWith('register');
});

test('recipient chooses the right company before accepting a request', async () => {
  api.mockImplementation(async (path) => {
    if (path === '/invitations/preview') return preview;
    if (path === '/organizations')
      return [
        { id: 'org-a', name: 'Maison Rive' },
        { id: 'org-b', name: 'Rive Distribution' },
      ];
    if (path.endsWith('/accept')) return { id, state: 'inProgress' };
    return [];
  });
  const onAccepted = vi.fn();
  render(
    <InvitationLanding
      credential={credential}
      user={{ id: 'user-1', email: 'supplier@example.test' }}
      onAccepted={onAccepted}
    />,
  );
  await userEvent
    .setup()
    .selectOptions(await screen.findByLabelText('Entreprise concernée'), 'org-b');
  await userEvent
    .setup()
    .click(screen.getByRole('button', { name: 'Accepter et ouvrir mon dossier' }));
  expect(api).toHaveBeenCalledWith('/invitations/' + id + '/accept', {
    secret,
    recipientOrgId: 'org-b',
  });
  expect(onAccepted).toHaveBeenCalledOnce();
});

test('an invited account with several companies must identify the target company', async () => {
  const request = {
    id: 'request-1',
    invitation_id: id,
    organization: 'Atelier Clair',
    partner: 'Maison Rive',
    moduleTitle: 'Redevances sur ventes',
    state: 'invited',
    period_start: '2026-01-01',
    period_end: '2026-03-31',
    due_date: '2026-04-15',
    required_documents: ['Relevé de ventes'],
  };
  api.mockImplementation(async (path) => {
    if (path === '/received-requests') return [request];
    if (path === '/organizations')
      return [
        { id: 'org-a', name: 'Maison Rive' },
        { id: 'org-b', name: 'Rive Distribution' },
      ];
    return { state: 'inProgress' };
  });
  render(<ReceivedRequests user={{ id: 'user-1' }} />);
  const user = userEvent.setup();
  await user.selectOptions(await screen.findByLabelText('Entreprise concernée'), 'org-a');
  await user.click(screen.getByRole('button', { name: 'Accepter et ouvrir mon dossier' }));
  expect(api).toHaveBeenCalledWith('/invitations/' + id + '/accept', { recipientOrgId: 'org-a' });
});

test('a recipient opens the guided redevance import only for an accepted 1.4 request', async () => {
  const request = {
    id: 'royalty-request',
    invitation_id: id,
    organization: 'Atelier Clair',
    partner: 'Maison Rive',
    module: 'royalties',
    version: 2,
    moduleTitle: 'Redevances sur ventes',
    state: 'inProgress',
    period_start: '2026-01-01',
    period_end: '2026-03-31',
    due_date: '2026-04-15',
    source_mode: 'signed',
    issuer_id: 'cabinet-compta',
    parameters: { productReference: 'SKU-A' },
    required_documents: ['Factures UBL'],
  };
  api.mockImplementation(async (path) => (path === '/received-requests' ? [request] : []));
  const onOpenRequest = vi.fn();
  render(<ReceivedRequests user={{ id: 'user-1' }} onOpenRequest={onOpenRequest} />);
  await userEvent
    .setup()
    .click(await screen.findByRole('button', { name: 'Répondre à la demande' }));
  expect(onOpenRequest).toHaveBeenCalledWith(
    expect.objectContaining({ requestId: 'royalty-request', module: 'royalties' }),
  );
});

test('a free recipient reads the dated receipt and answers a clarification without a new proof', async () => {
  const row = {
    ...preview,
    revision: 2,
    state: 'verified',
    period_start: preview.periodStart,
    period_end: preview.periodEnd,
    due_date: preview.dueDate,
    delivery: { at: Date.now(), id: 'delivery-id', sourceMode: 'declared', proofHash: 'abc' },
    reviews: [{ action: 'clarify', message: 'Confirmer la référence ?', at: Date.now() }],
  };
  api.mockImplementation(async (path) => (path === '/received-requests' ? [row] : []));
  render(<ReceivedRequests user={{ id: 'recipient' }} />);
  const user = userEvent.setup();
  await user.click(await screen.findByText('Consulter le reçu de remise'));
  expect(screen.getByText(/delivery-id/)).toBeVisible();
  await user.type(screen.getByLabelText(/Précision à envoyer/), 'Confirmée');
  await user.click(screen.getByRole('button', { name: 'Répondre gratuitement' }));
  expect(api).toHaveBeenCalledWith('/received-requests/' + id + '/reply', {
    revision: 2,
    message: 'Confirmée',
  });
  expect(screen.queryByText('Répondre à la demande')).toBeNull();
});
