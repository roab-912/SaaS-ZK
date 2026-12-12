// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { showInvoice } from '../../offline/invoice-view.js';
import { makeUblExamples } from '../../shared/ubl-examples.mjs';

test.each([
  [0, 'Facture DEMO-FA-000001', 'Net à payer', '146,38'],
  [1, 'Avoir DEMO-AV-000002', 'Montant de l’avoir à régler', '17,28'],
])('renders invoice or credit with parties, lines and total', (index, title, label, total) => {
  const view = document.createElement('section');
  showInvoice(view, new TextDecoder().decode(makeUblExamples()[index].bytes));
  expect(view.querySelector('h3').textContent).toBe(title);
  expect(view.querySelectorAll('.invoice-parties strong')).toHaveLength(2);
  expect(view.querySelectorAll('table:first-of-type tbody tr')[0].textContent).toContain(
    'Article de démonstration 1',
  );
  expect(view.querySelector('dl dt:last-of-type').textContent).toBe(label);
  expect(view.querySelector('dl dd:last-of-type').textContent).toBe(total + '\u00a0€');
  if (index === 1) expect(view.textContent).toContain('Facture de référence · DEMO-FA-000001');
});

test.each(['<Invoice/>', '<Invoice', '<!DOCTYPE Invoice><Invoice/>'])(
  'provides a fallback for unsupported documents',
  (xml) => {
    const view = document.createElement('section');
    showInvoice(view, xml);
    expect(view.textContent).toContain('Aperçu indisponible');
    expect(view.querySelector('table')).toBeNull();
  },
);
