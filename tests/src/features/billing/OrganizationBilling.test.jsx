// @vitest-environment jsdom
import React from 'react';
import { test, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../../../src/lib/api.js';
import { OrganizationBilling } from '../../../../src/features/billing/OrganizationBilling.jsx';
vi.mock('../../../../src/lib/api.js', () => ({ api: vi.fn() }));

const profile = {
  name: 'Atelier',
  line1: 'Rue A',
  city: 'Paris',
  postalCode: '75000',
  country: 'FR',
  email: 'compta@example.test',
  vatId: '',
};
const offer = {
  name: 'Forfait A',
  price: 'price_annual',
  units: 3,
  seats: 2,
  modules: ['royalties'],
};
const account = { enabled: true, profile, plans: [offer], invoices: [], canChoose: true };
const base = '/organizations/org/billing';

test('finance is opt-in and disabled without organization prices', async () => {
  api.mockReset().mockResolvedValue({ enabled: false });
  render(<OrganizationBilling org="org" name="Atelier" onWorkspace={vi.fn()} />);
  expect(api).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Forfait annuel et factures' }));
  expect(await screen.findByText(/tarifs annuels ne sont pas encore configurés/)).toBeVisible();
  expect(screen.queryByLabelText('Raison sociale')).toBeNull();
});
test('details and tax are reviewed before a separate confirmation, including after a stale quote', async () => {
  const user = userEvent.setup();
  let saved = false;
  api.mockReset().mockImplementation(async (path, body) => {
    if (path === base) return { ...account, profile: saved ? profile : null };
    if (path === base + '/profile') {
      saved = true;
      expect(body).toEqual(profile);
    }
    if (path === base + '/preview')
      return {
        offer,
        annual: { tax: 2000, total: 12000 },
        invoice: { tax: 2000, due: 12000 },
        currency: 'eur',
        token: 'quote',
        expires: Date.now() + 300000,
      };
    if (path === base + '/confirm') throw Error('Récapitulatif expiré.');
    return {};
  });
  render(<OrganizationBilling org="org" name="Atelier" onWorkspace={vi.fn()} returning />);
  for (const [label, value] of [
    ['Adresse e-mail du contact financier', profile.email],
    ['Adresse', profile.line1],
    ['Code postal', profile.postalCode],
    ['Ville', profile.city],
    ['Code pays à deux lettres', profile.country],
  ]) {
    await user.type(await screen.findByLabelText(label), value);
  }
  await user.click(screen.getByRole('button', { name: 'Enregistrer les coordonnées' }));
  await user.click(await screen.findByRole('button', { name: 'Voir le tarif · Forfait A' }));
  expect(await screen.findByText('Dont taxes annuelles')).toBeVisible();
  expect(screen.getByText(/120,00.*EUR/)).toBeVisible();
  expect(screen.getByText(/invités répondent gratuitement/)).toBeVisible();
  expect(api.mock.calls.some(([path]) => path === base + '/confirm')).toBe(false);
  await user.click(screen.getByRole('button', { name: 'Confirmer et ouvrir Stripe test' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Récapitulatif expiré');
  expect(api).toHaveBeenCalledWith(base + '/confirm', { token: 'quote' });
  expect(screen.queryByText('Confirmer et ouvrir Stripe test')).toBeNull();
});
test('returning administrators see their invoices and must confirm non-renewal', async () => {
  const user = userEvent.setup();
  const onWorkspace = vi.fn();
  api.mockReset().mockImplementation(async (path) =>
    path === base
      ? {
          ...account,
          subscription: {
            status: 'active',
            active: true,
            offer,
            cancel: false,
            end: Date.now() + 86400000,
          },
          invoices: [
            {
              number: 'A1',
              at: Date.now(),
              total: 12000,
              currency: 'eur',
              status: 'paid',
              url: 'https://invoice.stripe.com/i/abc',
            },
          ],
        }
      : { role: 'admin' },
  );
  render(<OrganizationBilling org="org" name="Atelier" returning onWorkspace={onWorkspace} />);
  expect(await screen.findByRole('link', { name: 'Voir la facture' })).toHaveAttribute(
    'rel',
    'noreferrer',
  );
  await user.click(screen.getByRole('button', { name: 'Arrêter le renouvellement' }));
  expect(api.mock.calls.some(([path]) => path === base + '/renewal')).toBe(false);
  await user.click(screen.getByRole('button', { name: 'Confirmer l’arrêt' }));
  expect(api).toHaveBeenCalledWith(base + '/renewal', { cancel: true });
  await waitFor(() => expect(onWorkspace).toHaveBeenCalledTimes(2));
});
