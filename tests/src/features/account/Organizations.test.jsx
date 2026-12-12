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
  await u.type(screen.getByLabelText('Référence stable de l’entreprise partenaire'), 'ACME');
  await u.type(screen.getByLabelText('Adresse du contact'), 'client@example.test');
  await u.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }));
  expect(api).toHaveBeenCalledWith('/organizations/b/drafts', {
    module: 'royalties',
    partner: 'ACME',
    contact: 'client@example.test',
  });
  expect(await screen.findByText('Enregistré.')).toBeVisible();
});
