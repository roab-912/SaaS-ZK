// @vitest-environment jsdom
import React from 'react';
import { test, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  PublicResponse,
  ResponseHeader,
} from '../../../../src/features/account/FundedResponse.jsx';
import { api } from '../../../../src/lib/api.js';
vi.mock('../../../../src/lib/api.js', () => ({ api: vi.fn() }));

test('the preview names the payer, support contact and inferable sales before an explicit transmission', async () => {
  const request = {
    id: 'test',
    revision: 2,
    organization: 'Atelier',
    requester_email: 'manager@example.test',
    partner: 'Manufacture',
    due_date: '2026-10-12',
    period_start: '2026-09-01',
    period_end: '2026-09-30',
    module: 'royalties',
    version: 2,
    source_mode: 'declared',
    parameters: { contractId: 'C-42', contractVersion: 'a', productReference: 'ABC', rateBps: 300 },
  };
  const envelope = {
    publicData: [
      { id: 'royalty_amount_cents', value: 30000 },
      { id: 'line_count', value: 2 },
      { id: 'document_count', value: 1 },
    ],
    circuit: { royalties: { requestContext: { parameters: request.parameters } } },
  };
  const setDelivery = vi.fn();
  render(
    <>
      <ResponseHeader request={request} step={2} />
      <PublicResponse
        request={request}
        envelope={envelope}
        setBusy={vi.fn()}
        setDelivery={setDelivery}
      />
    </>,
  );
  expect(screen.getByText('Contrôle pris en charge par Atelier')).toBeVisible();
  expect(screen.getByRole('link', { name: request.requester_email })).toBeVisible();
  expect(screen.getByText(/estimer les ventes nettes/)).toBeVisible();
  expect(screen.getByText(/300,00/)).toBeVisible();
  expect(screen.getByText('ABC · 3 %')).toBeVisible();
  expect(api).not.toHaveBeenCalled();
  api.mockResolvedValueOnce({ id: 'receipt' });
  await userEvent.click(screen.getByRole('button', { name: 'Transmettre ma réponse' }));
  expect(api).toHaveBeenCalledWith('/proofs', {
    envelope,
    funding: { requestId: 'test', revision: 2 },
  });
  expect(setDelivery).toHaveBeenCalledWith({ id: 'receipt' });
});
