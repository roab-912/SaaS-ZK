// @vitest-environment jsdom
import React from 'react';
import { test, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dashboard } from '../../../../src/features/dashboard/Dashboard.jsx';
test('the three tasks and two requests are separate from personal circuits', async () => {
  const nav = vi.fn();
  render(<Dashboard nav={nav} />);
  const user = userEvent.setup();
  for (const [name, target] of [
    ['Demander un contrôle', 'organizations'],
    ['Répondre à une demande', 'received'],
    ['Vérifier un fichier', 'verify'],
    ['Tous les circuits', 'circuits'],
  ]) {
    await user.click(screen.getByRole('button', { name }));
    expect(nav).toHaveBeenLastCalledWith(target);
  }
  for (const [title, module] of [
    [/TVA facturée/, 'vat'],
    [/Redevances sur ventes/, 'royalties'],
  ]) {
    await user.click(screen.getByRole('button', { name: title }));
    expect(nav).toHaveBeenLastCalledWith('organizations', { module });
  }
  expect(screen.queryByText('Condition de majorité')).toBeNull();
  expect(screen.queryByLabelText('Consommation de votre abonnement')).toBeNull();
});

test('personal quotas stay separate from sponsored replies', async () => {
  const nav = vi.fn();
  const usage = {
    limits: { name: 'Clair Essentiel', circuits: 10, proofs: 20, generations: 30 },
    circuits: 4,
    proofs: 6,
    generations: 8,
    pending: 1,
  };
  render(<Dashboard nav={nav} usage={usage} />);
  const panel = screen.getByLabelText('Consommation de votre abonnement');
  expect(panel).toHaveTextContent('Abonnement personnel · Clair Essentiel');
  expect(panel).toHaveTextContent('4 / 10 circuits enregistrés');
  expect(panel).toHaveTextContent('ne consomment pas vos quotas personnels');
  await userEvent.click(screen.getByRole('button', { name: 'Gérer mon abonnement' }));
  expect(nav).toHaveBeenCalledWith('billing');
});
