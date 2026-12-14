import { test, expect } from 'vitest';
import { expectedRoyalty } from './helpers/royalty-oracle.mjs';
import { royaltyTestLines } from './helpers/royalties.mjs';

test('independent commercial acceptance vectors round once and symmetrically at period end', () => {
  const due = (lines) => expectedRoyalty(lines, 'SKU-A', 300);
  const sale = (netCents, productReference = 'SKU-A') => ({
    kind: 'sale',
    productReference,
    netCents,
  });
  const credit = (n, p) => ({ ...sale(n, p), kind: 'credit' });
  expect(due(royaltyTestLines)).toBe(30000);
  expect(due([sale(10000), credit(2500, 'SKU-B')])).toBe(300);
  expect(due([sale(10000, 'SKU-B')])).toBe(0);
  expect(due([credit(10000)])).toBe(-300);
  expect(due([sale(50)])).toBe(2);
  expect(due([credit(50)])).toBe(-2);
  expect(due([sale(50), sale(50)])).toBe(3);
  expect(due([])).toBe(0);
});
