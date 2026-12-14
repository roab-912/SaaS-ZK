// @vitest-environment jsdom
import React from 'react';
import { expect, test, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Navigation } from '../../../src/components/Navigation.jsx';

const member = { id: 'guest', email: 'partner@example.test' };
const button = (name) => screen.getByRole('button', { name, exact: true });
function show(user, page = 'home') {
  const props = {
    user,
    page,
    mobile: false,
    navigate: vi.fn(),
    logout: vi.fn(),
    setMobile: vi.fn(),
  };
  const view = render(<Navigation {...props} />);
  return { ...props, ...view };
}

test('visitors can verify directly and reach the public tools without seeing member actions', async () => {
  const { navigate } = show(null);
  const links = within(screen.getByRole('navigation', { name: 'Navigation principale' }));
  expect(links.getAllByRole('button').map((b) => b.textContent.trim())).toEqual([
    'Vue d’ensemble',
    'Vérifier une preuve',
    'Plus',
  ]);
  await userEvent.click(button('Vérifier une preuve'));
  expect(navigate).toHaveBeenCalledWith('verify');
  await userEvent.click(button('Plus'));
  expect(screen.getByRole('link', { name: 'Espace personnel' })).toHaveAttribute(
    'href',
    '/espace-personnel',
  );
  expect(screen.queryByRole('button', { name: 'Administration' })).toBeNull();
  await userEvent.click(button('Sources de confiance'));
  expect(navigate).toHaveBeenLastCalledWith('issuers');
  expect(button('Plus')).toHaveAttribute('aria-expanded', 'false');
});

test('the account and tools disclosures never overlap and Escape restores keyboard focus', async () => {
  const { logout } = show(member, 'received');
  expect(button('Demandes reçues')).toHaveAttribute('aria-current', 'page');
  expect(button('Espaces organisation')).toBeVisible();
  expect(screen.queryByText(member.email)).toBeNull();
  await userEvent.click(button('Plus'));
  expect(button('Mes preuves')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Administration' })).toBeNull();
  await userEvent.click(button('Mon compte'));
  expect(button('Plus')).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByText(member.email)).toBeVisible();
  await userEvent.tab();
  await userEvent.keyboard('{Escape}');
  expect(button('Mon compte')).toHaveFocus();
  expect(screen.queryByText(member.email)).toBeNull();
  await userEvent.click(button('Mon compte'));
  await userEvent.click(button('Se déconnecter'));
  expect(logout).toHaveBeenCalledOnce();
});

test('administrators find the active administration page in Plus and changing pages closes it', async () => {
  const { rerender, ...props } = show({ ...member, admin: true }, 'admin');
  await userEvent.click(button('Plus'));
  expect(button('Administration')).toHaveAttribute('aria-current', 'page');
  rerender(
    <Navigation
      user={props.user}
      page="home"
      mobile={false}
      setMobile={props.setMobile}
      navigate={props.navigate}
      logout={props.logout}
    />,
  );
  expect(button('Plus')).toHaveAttribute('aria-expanded', 'false');
  expect(button('Vue d’ensemble')).toHaveAttribute('aria-current', 'page');
});
